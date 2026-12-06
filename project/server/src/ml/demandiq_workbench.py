"""DemandIQ standalone data-science workbench.

This module complements demand_models.py and mirrors the useful data workflow
from DemandIQ's TypeScript client: flexible sales-file loading, quality checks,
EDA summaries, store/item selection, chronological model evaluation, forecasts,
unit-based inventory planning, and JSON report export.

Nothing here is wired into or required by the existing web application.
"""
from __future__ import annotations

import csv
import json
import math
import re
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Literal

if __package__:  # package import or direct notebook/script import
    from .demand_models import (
        ModelEvaluation,
        ModelName,
        SeriesPoint,
        _find_column,
        _parse_date,
        _parse_number,
        evaluate_models,
        forecast_with_model,
        MODEL_LABELS,
    )
else:  # fallback for running directly from src/ml/
    from demand_models import (
        ModelEvaluation,
        ModelName,
        SeriesPoint,
        _find_column,
        _parse_date,
        _parse_number,
        evaluate_models,
        forecast_with_model,
        MODEL_LABELS,
    )

DateFormat = Literal["auto", "mdy", "dmy", "ymd"]


@dataclass
class DemandDataset:
    filename: str
    headers: list[str]
    date_column: str
    sales_column: str
    store_column: str | None
    item_column: str | None
    measure_label: str
    row_count: int
    skipped_rows: int
    duplicate_keys: int
    total_sales: float
    min_date: str
    max_date: str
    stores: list[str]
    items: list[str]
    daily_totals: dict[str, float]
    monthly_totals: dict[str, float]
    store_totals: dict[str, float]
    item_totals: dict[str, float]
    pair_daily: dict[tuple[str, str], dict[str, float]]

    def series_for(self, store: str | None = None, item: str | None = None) -> list[SeriesPoint]:
        """Return observed dates only; absent calendar dates are not filled with zero."""
        totals: dict[str, float] = {}
        for (series_store, series_item), by_date in self.pair_daily.items():
            if store is not None and series_store != store:
                continue
            if item is not None and series_item != item:
                continue
            for day, amount in by_date.items():
                totals[day] = totals.get(day, 0.0) + amount
        return [SeriesPoint(day, amount) for day, amount in sorted(totals.items())]

    def summary(self) -> dict:
        return {
            "filename": self.filename,
            "valid_rows": self.row_count,
            "skipped_rows": self.skipped_rows,
            "repeated_date_store_item_keys": self.duplicate_keys,
            "total_sales": self.total_sales,
            "measure": self.measure_label,
            "date_range": [self.min_date, self.max_date],
            "stores": self.stores,
            "products": self.items,
            "mapped_columns": {
                "date": self.date_column,
                "sales": self.sales_column,
                "store": self.store_column,
                "product": self.item_column,
            },
            "top_stores": _top(self.store_totals),
            "top_products": _top(self.item_totals),
            "monthly_totals": [
                {"month": month, "sales": sales}
                for month, sales in sorted(self.monthly_totals.items())
            ],
        }


def _natural_key(value: str) -> tuple:
    return tuple((0, int(part)) if part.isdigit() else (1, part.casefold()) for part in re.split(r"(\d+)", value))


def _top(totals: dict[str, float], limit: int = 10) -> list[dict]:
    return [
        {"name": name, "sales": value}
        for name, value in sorted(totals.items(), key=lambda pair: pair[1], reverse=True)[:limit]
    ]


def _measure_label(column: str) -> str:
    normalized = re.sub(r"[\W_]+", "", column.lower())
    if re.search(r"(unit|qty|quantity|demand|volume)", normalized):
        return "units"
    if re.search(r"(revenue|amount|value|money|sales)", normalized):
        return "sales value"
    return "sales"


def load_demand_dataset(
    path: str | Path,
    *,
    date_col: str | None = None,
    sales_col: str | None = None,
    store_col: str | None = None,
    item_col: str | None = None,
    date_format: DateFormat = "auto",
) -> DemandDataset:
    """Read CSV/TSV, detect common headers, optionally map fields, and summarize quality."""
    file_path = Path(path)
    with file_path.open("r", encoding="utf-8-sig", newline="") as stream:
        sample = stream.read(8192)
        stream.seek(0)
        try:
            dialect = csv.Sniffer().sniff(sample, delimiters=",\t;|")
        except csv.Error:
            dialect = csv.excel
        reader = csv.DictReader(stream, dialect=dialect)
        headers = reader.fieldnames or []
        if not headers:
            raise ValueError("The selected file is empty or has no header row.")
        date_header = _find_column(headers, date_col, ("date", "day", "datetime", "timestamp", "orderdate", "transactiondate", "salesdate", "saledate", "invoicedate", "ds", "period", "time", "when"), "date")
        sales_header = _find_column(headers, sales_col, ("sales", "sale", "units", "quantity", "qty", "unitsold", "qtysold", "salesqty", "salesquantity", "demand", "target", "revenue", "netsales", "totalsales", "salesamount", "amount", "value", "y"), "sales")
        store_header = _find_column(headers, store_col, ("store", "storeid", "storename", "shop", "shopid", "location", "locationid", "branch", "branchid", "outlet", "outletid"), "store")
        item_header = _find_column(headers, item_col, ("item", "itemid", "product", "productid", "productname", "sku", "skuid", "article", "variant", "category"), "item")

        daily: dict[str, float] = {}
        monthly: dict[str, float] = {}
        store_totals: dict[str, float] = {}
        item_totals: dict[str, float] = {}
        pair_daily: dict[tuple[str, str], dict[str, float]] = {}
        seen: set[tuple[str, str, str]] = set()
        row_count = skipped_rows = duplicate_keys = 0
        total_sales = 0.0
        min_date, max_date = "9999-12-31", "0000-01-01"

        for row in reader:
            try:
                day = _parse_date(row.get(date_header, ""), date_format)
                sales = _parse_number(row.get(sales_header, ""))
                store = str((row.get(store_header, "") if store_header else "All stores") or "Unknown").strip() or "Unknown"
                item = str((row.get(item_header, "") if item_header else "All products") or "All products").strip() or "Unknown"
            except (ValueError, TypeError):
                skipped_rows += 1
                continue
            key = (store, item, day)
            if key in seen:
                duplicate_keys += 1
            seen.add(key)
            row_count += 1
            total_sales += sales
            daily[day] = daily.get(day, 0.0) + sales
            month = day[:7]
            monthly[month] = monthly.get(month, 0.0) + sales
            store_totals[store] = store_totals.get(store, 0.0) + sales
            item_totals[item] = item_totals.get(item, 0.0) + sales
            pair = pair_daily.setdefault((store, item), {})
            pair[day] = pair.get(day, 0.0) + sales
            min_date, max_date = min(min_date, day), max(max_date, day)

    if row_count == 0:
        raise ValueError("No valid rows found. Check date/sales mapping, date format, and non-negative numeric sales values.")
    if store_header is None:
        stores = ["All stores"]
    else:
        stores = sorted(store_totals, key=_natural_key)
    if item_header is None:
        items = ["All products"]
    else:
        items = sorted(item_totals, key=_natural_key)
    return DemandDataset(
        filename=file_path.name, headers=headers, date_column=date_header, sales_column=sales_header,
        store_column=store_header, item_column=item_header, measure_label=_measure_label(sales_header),
        row_count=row_count, skipped_rows=skipped_rows, duplicate_keys=duplicate_keys,
        total_sales=total_sales, min_date=min_date, max_date=max_date, stores=stores, items=items,
        daily_totals=daily, monthly_totals=monthly, store_totals=store_totals,
        item_totals=item_totals, pair_daily=pair_daily,
    )


def _baseline_forecast(points: list[SeriesPoint], horizon: int) -> dict:
    if not points:
        return {"mean": 0.0, "deviation": 0.0, "points": []}
    values = [point.sales for point in points]
    latest = values[-7:]
    mean = sum(latest) / len(latest)
    recent = values[-28:]
    avg = sum(recent) / len(recent)
    deviation = math.sqrt(sum((value - avg) ** 2 for value in recent) / (len(recent) - 1)) if len(recent) > 1 else 0.0
    from datetime import date, timedelta
    last_date = date.fromisoformat(points[-1].date)
    forecasts = [{"date": (last_date + timedelta(days=i + 1)).isoformat(), "sales": mean} for i in range(horizon)]
    return {"mean": mean, "deviation": deviation, "points": forecasts}


def run_workbench(
    path: str | Path,
    *,
    dataset: DemandDataset | None = None,
    store: str | None = None,
    item: str | None = None,
    horizon: int = 7,
    current_stock: float = 0,
    lead_days: int = 7,
    service_z: float = 1.65,
    date_col: str | None = None,
    sales_col: str | None = None,
    store_col: str | None = None,
    item_col: str | None = None,
    date_format: DateFormat = "auto",
    run_models: bool = True,
) -> dict:
    """Complete parse → profile → choose method → forecast → inventory → report workflow."""
    if horizon < 1:
        raise ValueError("Forecast horizon must be at least one day.")
    if lead_days < 1:
        raise ValueError("Lead time must be at least one day.")
    if dataset is None:
        dataset = load_demand_dataset(path, date_col=date_col, sales_col=sales_col,
                                      store_col=store_col, item_col=item_col, date_format=date_format)
    selected_store = store if store is not None else (dataset.stores[0] if dataset.store_column else None)
    selected_item = item if item is not None else (dataset.items[0] if dataset.item_column else None)
    if selected_store is not None and selected_store not in dataset.stores:
        raise ValueError(f"Store {selected_store!r} not found. Available: {', '.join(dataset.stores)}")
    if selected_item is not None and selected_item not in dataset.items:
        raise ValueError(f"Product {selected_item!r} not found. Available: {', '.join(dataset.items)}")
    points = dataset.series_for(selected_store, selected_item)
    if not points:
        raise ValueError("No observations found for the selected store/product.")

    evaluation: ModelEvaluation | None = evaluate_models(points) if run_models and len(points) >= 9 else None
    if evaluation is not None:
        selected_model = evaluation.best_model
        forecast = forecast_with_model(points, horizon, selected_model)
        method_label = MODEL_LABELS[selected_model]
        selection_note = "Selected by chronological validation; reported test metrics use a later untouched window."
    else:
        selected_model = None
        forecast = _baseline_forecast(points, horizon)
        method_label = "7-observation mean baseline"
        selection_note = "Fewer than 9 observed dates: not enough history for separate train/validation/test evaluation, so the transparent 7-observation baseline is shown."

    safety_stock = forecast["deviation"] * service_z * math.sqrt(lead_days)
    reorder_point = forecast["mean"] * lead_days + safety_stock
    inventory = None
    if dataset.measure_label == "units":
        inventory = {
            "current_stock": current_stock,
            "lead_days": lead_days,
            "service_level_z": service_z,
            "daily_forecast_mean": forecast["mean"],
            "safety_stock": safety_stock,
            "reorder_point": reorder_point,
            "recommended_order": max(0, math.ceil(reorder_point - current_stock)),
            "status": "High" if current_stock < forecast["mean"] * lead_days else "Watch" if current_stock < reorder_point else "Low",
        }

    return {
        "dataset": dataset.summary(),
        "selection": {"store": selected_store or "All stores", "item": selected_item or "All products", "observations": len(points)},
        "evaluation": evaluation.to_dict() if evaluation else None,
        "evaluation_note": selection_note,
        "selected_method": selected_model,
        "selected_method_label": method_label,
        "forecast": {"horizon_days": horizon, **forecast},
        "inventory": inventory,
        "assumptions": [
            "Only observed dates are used; unreported dates are not converted to zero demand.",
            "The point forecast does not model promotions, stockouts, or external drivers.",
            "Inventory recommendations are calculations from user-supplied stock/lead-time assumptions, not purchase orders.",
        ],
    }


def export_report(result: dict, destination: str | Path) -> Path:
    """Write a portable JSON analysis report."""
    output = Path(destination)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(result, indent=2, ensure_ascii=False), encoding="utf-8")
    return output


def answer_question(question: str, result: dict) -> str:
    """Small rule-based helper grounded in the current workbench result."""
    q = question.casefold()
    dataset, forecast = result["dataset"], result["forecast"]
    if "highest" in q and "store" in q:
        rows = dataset["top_stores"]
        return f"Highest recorded store total: {rows[0]['name']} ({rows[0]['sales']:,.1f})." if rows else "No store dimension was found."
    if "highest" in q or "top product" in q or "product" in q:
        rows = dataset["top_products"]
        return f"Highest recorded product total: {rows[0]['name']} ({rows[0]['sales']:,.1f})." if rows else "No product dimension was found."
    if "forecast" in q or "predict" in q or "next" in q:
        return f"{forecast['horizon_days']}-day forecast using {result['selected_method_label']}: {sum(p['sales'] for p in forecast['points']):,.1f} {dataset['measure']} total ({forecast['mean']:,.1f} per day)."
    if "reorder" in q or "inventory" in q or "stock" in q:
        return f"Reorder point is {result['inventory']['reorder_point']:,.1f} units." if result["inventory"] else "Inventory planning is unavailable because the selected target is not a unit/quantity measure."
    return f"Loaded {dataset['valid_rows']:,} valid rows from {dataset['filename']} ({dataset['date_range'][0]} to {dataset['date_range'][1]}). Ask about highest product/store, forecast, or reorder point."


def main() -> None:
    import argparse
    parser = argparse.ArgumentParser(description="DemandIQ CSV data-science workbench: EDA, model evaluation, forecasting and inventory planning.")
    parser.add_argument("csv", type=Path, help="Path to a CSV/TSV sales dataset")
    parser.add_argument("--store", help="Optional store name/ID; defaults to the first detected store")
    parser.add_argument("--item", help="Optional product name/ID; defaults to the first detected product")
    parser.add_argument("--date-col", help="Date/time header; auto-detected by default")
    parser.add_argument("--sales-col", help="Quantity/sales header; auto-detected by default")
    parser.add_argument("--store-col", help="Store header; auto-detected and optional")
    parser.add_argument("--item-col", help="Product header; auto-detected and optional")
    parser.add_argument("--date-format", choices=("auto", "mdy", "dmy", "ymd"), default="auto")
    parser.add_argument("--horizon", type=int, default=7, help="Forecast horizon in days")
    parser.add_argument("--stock", type=float, default=0, help="Current stock units")
    parser.add_argument("--lead-days", type=int, default=7, help="Supplier lead time in days")
    parser.add_argument("--service-z", type=float, default=1.65, help="Safety stock z-score: 1.28/1.65/2.33 for 90/95/99%")
    parser.add_argument("--output", type=Path, default=Path("demandiq_report.json"), help="JSON report output path")
    args = parser.parse_args()
    result = run_workbench(
        args.csv, store=args.store, item=args.item, horizon=args.horizon,
        current_stock=args.stock, lead_days=args.lead_days, service_z=args.service_z,
        date_col=args.date_col, sales_col=args.sales_col, store_col=args.store_col,
        item_col=args.item_col, date_format=args.date_format,
    )
    report = export_report(result, args.output)
    print(json.dumps(result, indent=2, ensure_ascii=False))
    print(f"\nReport saved to: {report}")


if __name__ == "__main__":
    main()
