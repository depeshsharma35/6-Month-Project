"""DemandIQ forecasting models and chronological evaluation.

Compares three machine-learning regressors - Random Forest, Ridge regression and
XGBoost (gradient boosting) - using a chronological validation window to select the
model; reported MAE/RMSE/WAPE/bias are computed on a later untouched test window.

Each model learns "calendar features of a date -> sales on that date" (day of week,
month, day-of-year season) and forecasts every future date directly, so it needs no
past sales at prediction time. Requires numpy, scikit-learn and xgboost
(pip install -r requirements.txt). If xgboost is not installed, scikit-learn's
HistGradientBoostingRegressor is used instead and its label says so.

Example:
    python backend/demand_models.py data/StoreDemand_100k.csv --store 01 --item 01
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import pickle
import re
from dataclasses import asdict, dataclass
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Iterable, Literal, Sequence

try:
    import numpy as np
    from sklearn.ensemble import GradientBoostingRegressor, HistGradientBoostingRegressor, RandomForestRegressor
    from sklearn.linear_model import Ridge
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler
except ImportError as error:  # pragma: no cover - explains the fix instead of a bare traceback
    raise ImportError("DemandIQ forecasting needs numpy and scikit-learn. "
                      "Run: .venv\\Scripts\\pip install -r requirements.txt (from the server folder).") from error
try:
    import xgboost
except ImportError:  # gradient boosting falls back to scikit-learn (see _build_model)
    xgboost = None

ModelName = Literal["randomForest", "ridge", "gradientBoosting", "xgboost"]
_BUNDLE_PATH = Path(__file__).with_name("demandiq_model_bundle.pkl")
with _BUNDLE_PATH.open("rb") as _bundle_file:
    MODEL_BUNDLE = pickle.load(_bundle_file)
if MODEL_BUNDLE.get("format_version") != 1:
    raise RuntimeError("Unsupported DemandIQ model bundle version")
MODEL_CONFIG: dict[str, dict] = MODEL_BUNDLE["models"]
MODEL_LABELS: dict[ModelName, str] = {name: config["label"] for name, config in MODEL_CONFIG.items()}
if xgboost is None and "xgboost" in MODEL_LABELS:
    MODEL_LABELS["xgboost"] = "Gradient boosting (scikit-learn; xgboost not installed)"
MODEL_NAMES: tuple[ModelName, ...] = tuple(MODEL_CONFIG)  # type: ignore[assignment]

DATE_ALIASES = ("date", "day", "datetime", "timestamp", "orderdate", "transactiondate", "salesdate", "saledate", "invoicedate", "ds", "period", "time", "when")
SALES_ALIASES = ("sales", "sale", "units", "quantity", "qty", "unitsold", "qtysold", "salesqty", "salesquantity", "demand", "target", "revenue", "netsales", "totalsales", "salesamount", "amount", "value", "y")
STORE_ALIASES = ("store", "storeid", "storename", "shop", "shopid", "location", "locationid", "branch", "branchid", "outlet", "outletid")
ITEM_ALIASES = ("item", "itemid", "product", "productid", "productname", "sku", "skuid", "article", "variant", "category")


@dataclass(frozen=True)
class SeriesPoint:
    date: str
    sales: float


@dataclass(frozen=True)
class ModelScore:
    name: ModelName
    label: str
    validation_wape: float | None
    mae: float
    rmse: float
    wape: float | None
    bias: float


@dataclass(frozen=True)
class ModelEvaluation:
    best_model: ModelName
    scores: tuple[ModelScore, ...]
    train_count: int
    validation_count: int
    test_count: int
    validation_start: str
    validation_end: str
    test_start: str
    test_end: str

    def to_dict(self) -> dict:
        return asdict(self)


def _normalize_header(value: str) -> str:
    return re.sub(r"[\W_]+", "", value.lower(), flags=re.UNICODE)


def _find_column(headers: Sequence[str], requested: str | None, aliases: Sequence[str], kind: str) -> str | None:
    if requested:
        if requested not in headers:
            raise ValueError(f"Column {requested!r} was not found. Available columns: {', '.join(headers)}")
        return requested
    normalized = [_normalize_header(header) for header in headers]
    for alias in aliases:
        if alias in normalized:
            return headers[normalized.index(alias)]
    patterns = {
        "date": r"(date|day|time|period)",
        "sales": r"(sales|units|quantity|qty|demand|revenue|amount|target|volume|sold)$",
        "store": r"(store|shop|branch|outlet|location)(id|name)?$",
        "item": r"(item|product|sku|article)(id|name)?$",
    }
    pattern = patterns[kind]
    for header, normalized_header in zip(headers, normalized):
        if re.search(pattern, normalized_header):
            return header
    if kind in ("store", "item"):
        return None
    raise ValueError(f"Could not identify the {kind} column. Pass its name explicitly.")


def _parse_date(value: str, mode: str = "auto") -> str:
    text = str(value or "").strip()
    if not text:
        raise ValueError("empty date")
    if re.fullmatch(r"\d{5}(?:\.\d+)?", text):
        serial = float(text)
        if serial >= 15_000:
            return (datetime(1899, 12, 30) + timedelta(days=int(serial))).date().isoformat()
    numeric_date = re.fullmatch(r"(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})", text)
    if numeric_date:
        first, second, third = (int(part) for part in numeric_date.groups())
        if len(numeric_date.group(1)) == 4:
            year, month, day = first, second, third
        else:
            year = third + (2000 if third < 50 else 1900) if third < 100 else third
            day_first = mode == "dmy" or (mode == "auto" and first > 12 and second <= 12)
            month, day = (second, first) if day_first else (first, second)
        try:
            return date(year, month, day).isoformat()
        except ValueError as error:
            raise ValueError(f"invalid date {value!r}") from error
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
        if parsed.tzinfo:
            parsed = parsed.astimezone(timezone.utc)
        return parsed.date().isoformat()
    except ValueError:
        pass
    for fmt in ("%Y/%m/%d", "%Y.%m.%d", "%d/%m/%Y", "%m/%d/%Y", "%d-%m-%Y", "%m-%d-%Y", "%d.%m.%Y", "%m.%d.%Y"):
        try:
            return datetime.strptime(text, fmt).date().isoformat()
        except ValueError:
            continue
    raise ValueError(f"unrecognized date {value!r}")


def _parse_number(value: str) -> float:
    text = re.sub(r"\b(?:USD|CAD|AUD|EUR|GBP|INR|JPY)\b", "", str(value or "").strip(), flags=re.I)
    text = re.sub(r"[\s$€£₹¥]", "", text)
    if text.startswith("(") and text.endswith(")"):
        text = "-" + text[1:-1]
    if "," in text and "." in text:
        if text.rfind(",") > text.rfind("."):
            text = text.replace(".", "").replace(",", ".")
        else:
            text = text.replace(",", "")
    elif "," in text:
        text = text.replace(",", "") if re.fullmatch(r"-?\d{1,3}(,\d{3})+", text) else text.replace(",", ".")
    number = float(text)
    if not math.isfinite(number) or number < 0:
        raise ValueError(f"expected a finite non-negative value, got {value!r}")
    return number


def load_sales_csv(
    path: str | Path,
    *,
    date_col: str | None = None,
    sales_col: str | None = None,
    store_col: str | None = None,
    item_col: str | None = None,
    store: str | None = None,
    item: str | None = None,
    date_format: Literal["auto", "mdy", "dmy", "ymd"] = "auto",
) -> list[SeriesPoint]:
    """Read CSV/TSV sales, map common headers, filter optional dimensions, sum duplicate dates."""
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
            raise ValueError("CSV must have a header row.")
        d_col = _find_column(headers, date_col, DATE_ALIASES, "date")
        y_col = _find_column(headers, sales_col, SALES_ALIASES, "sales")
        s_col = _find_column(headers, store_col, STORE_ALIASES, "store") if store_col or store is not None else _find_column(headers, None, STORE_ALIASES, "store")
        i_col = _find_column(headers, item_col, ITEM_ALIASES, "item") if item_col or item is not None else _find_column(headers, None, ITEM_ALIASES, "item")
        totals: dict[str, float] = {}
        skipped = 0
        for row in reader:
            try:
                row_store = str((row.get(s_col, "") if s_col else "All stores") or "Unknown").strip() or "Unknown"
                row_item = str((row.get(i_col, "") if i_col else "All products") or "All products").strip() or "Unknown"
                if store is not None and row_store != str(store):
                    continue
                if item is not None and row_item != str(item):
                    continue
                day = _parse_date(row.get(d_col, ""), date_format)
                sales = _parse_number(row.get(y_col, ""))
            except (ValueError, TypeError):
                skipped += 1
                continue
            totals[day] = totals.get(day, 0.0) + sales
    if not totals:
        raise ValueError(f"No valid sales rows matched the requested mapping and store/item filters; {skipped} rows were skipped.")
    points = [SeriesPoint(day, sales) for day, sales in sorted(totals.items())]
    return points


def _features(day: str, one_hot_weekday: bool) -> list[float]:
    """Calendar features known in advance for any date: weekday, month and season of the year."""
    d = date.fromisoformat(day)
    angle = 2 * math.pi * d.timetuple().tm_yday / 365.25
    weekday = [1.0 if d.weekday() == k else 0.0 for k in range(7)] if one_hot_weekday else [float(d.weekday())]
    return weekday + [float(d.month), math.sin(angle), math.cos(angle)]


def _build_model(model: ModelName):
    """Create an unfitted regressor using the settings stored in the model bundle."""
    params = dict(MODEL_CONFIG[model]["params"])
    if model == "ridge":
        return make_pipeline(StandardScaler(), Ridge(**params))  # linear: features are scaled first
    if model == "randomForest":
        return RandomForestRegressor(**params)
    if model == "gradientBoosting":
        return GradientBoostingRegressor(**params)
    if model == "xgboost":
        if xgboost is None:  # same idea (boosted trees), from scikit-learn
            return HistGradientBoostingRegressor(max_iter=params["n_estimators"], learning_rate=params["learning_rate"],
                                                 max_depth=params["max_depth"], random_state=params["random_state"])
        return None  # trained with xgboost's own API in _fit_predict
    raise ValueError(f"Unknown model {model!r}; choose one of {MODEL_NAMES}.")


def _fit_predict(model: ModelName, history: Sequence[SeriesPoint], dates: Sequence[str]) -> list[float]:
    """Train `model` on `history` only, then predict sales for each date in `dates` (never below zero)."""
    if not dates:
        return []
    one_hot = model == "ridge"  # a linear model needs one column per weekday; trees do not
    X = np.array([_features(p.date, one_hot) for p in history])
    y = np.array([p.sales for p in history])
    X_future = np.array([_features(day, one_hot) for day in dates])
    estimator = _build_model(model)
    if estimator is None:  # XGBoost (native API: independent of the installed scikit-learn version)
        params = dict(MODEL_CONFIG["xgboost"]["params"])
        rounds = params.pop("n_estimators")
        params["seed"] = params.pop("random_state")
        booster = xgboost.train(params, xgboost.DMatrix(X, label=y), num_boost_round=rounds)
        predictions = booster.predict(xgboost.DMatrix(X_future))
    else:
        predictions = estimator.fit(X, y).predict(X_future)
    return [max(0.0, float(value)) for value in predictions]


def _score_window(models: Sequence[ModelName], train: Sequence[SeriesPoint], targets: Sequence[SeriesPoint]) -> dict[ModelName, dict[str, float | None]]:
    """Fit each model on `train` only and forecast the whole `targets` window at once."""
    actual_abs = sum(abs(point.sales) for point in targets)
    scores = {}
    for name in models:
        predicted = _fit_predict(name, train, [point.date for point in targets])
        errors = [forecast - point.sales for forecast, point in zip(predicted, targets)]
        absolute = sum(abs(error) for error in errors)
        scores[name] = {
            "mae": absolute / len(targets),
            "rmse": math.sqrt(sum(error * error for error in errors) / len(targets)),
            "wape": absolute / actual_abs * 100 if actual_abs else None,
            "bias": sum(errors) / len(targets),
        }
    return scores


def _rank_score(score: dict[str, float | None]) -> float:
    return score["wape"] if score["wape"] is not None else score["rmse"]


def _coerce_points(points: Iterable[SeriesPoint | dict]) -> list[SeriesPoint]:
    result = [point if isinstance(point, SeriesPoint) else SeriesPoint(str(point["date"]), float(point["sales"])) for point in points]
    result.sort(key=lambda point: point.date)
    if any(not math.isfinite(point.sales) or point.sales < 0 for point in result):
        raise ValueError("Observed sales must be finite and non-negative.")
    return result


def evaluate_models(points: Iterable[SeriesPoint | dict]) -> ModelEvaluation:
    """Chronologically train, select on validation WAPE, and score on later untouched test."""
    ordered = _coerce_points(points)
    minimum = MODEL_BUNDLE["evaluation"]["minimum_observations"]
    if len(ordered) < minimum:
        raise ValueError(f"At least {minimum} observed dates are required for training, validation, and test windows.")
    evaluation = MODEL_BUNDLE["evaluation"]
    validation_count = min(evaluation["max_validation_observations"], max(1, math.floor(len(ordered) * evaluation["validation_fraction"])))
    test_count = validation_count
    train_count = len(ordered) - validation_count - test_count
    if train_count < 7:
        raise ValueError("At least 7 training observations plus separate validation and test dates are required.")
    validation = ordered[train_count : train_count + validation_count]
    test = ordered[train_count + validation_count :]
    validation_scores = _score_window(MODEL_NAMES, ordered[:train_count], validation)
    ranked = sorted(MODEL_NAMES, key=lambda name: _rank_score(validation_scores[name]))
    test_scores = _score_window(MODEL_NAMES, ordered[: train_count + validation_count], test)
    scores = tuple(
        ModelScore(
            name=name,
            label=MODEL_LABELS[name],
            validation_wape=validation_scores[name]["wape"],
            mae=test_scores[name]["mae"],
            rmse=test_scores[name]["rmse"],
            wape=test_scores[name]["wape"],
            bias=test_scores[name]["bias"],
        )
        for name in ranked
    )
    return ModelEvaluation(
        best_model=ranked[0], scores=scores, train_count=train_count,
        validation_count=validation_count, test_count=test_count,
        validation_start=validation[0].date, validation_end=validation[-1].date,
        test_start=test[0].date, test_end=test[-1].date,
    )


def forecast_with_model(points: Iterable[SeriesPoint | dict], horizon: int, model: ModelName) -> dict:
    ordered = _coerce_points(points)
    if horizon < 0:
        raise ValueError("horizon must be non-negative")
    if model not in MODEL_NAMES:
        raise ValueError(f"Unknown model {model!r}; choose one of {MODEL_NAMES}.")
    if not ordered:
        return {"mean": 0.0, "deviation": 0.0, "points": []}
    history = [point.sales for point in ordered]
    recent = history[-28:]
    average = sum(recent) / len(recent)
    deviation = math.sqrt(sum((value - average) ** 2 for value in recent) / (len(recent) - 1)) if len(recent) > 1 else 0.0
    last_date = date.fromisoformat(ordered[-1].date)
    dates = [(last_date + timedelta(days=index + 1)).isoformat() for index in range(horizon)]
    values = _fit_predict(model, ordered, dates)
    forecasts = [{"date": day, "sales": value} for day, value in zip(dates, values)]
    mean = sum(point["sales"] for point in forecasts) / len(forecasts) if forecasts else 0.0
    return {"mean": mean, "deviation": deviation, "points": forecasts}


def run_csv_evaluation(path: str | Path, *, store: str | None = None, item: str | None = None, horizon: int = 7, **column_options) -> dict:
    points = load_sales_csv(path, store=store, item=item, **column_options)
    result = evaluate_models(points)
    forecast = forecast_with_model(points, horizon, result.best_model)
    return {"source": str(path), "observations": len(points), "store": store, "item": item,
            "evaluation": result.to_dict(), "forecast": {"model": result.best_model, **forecast}}


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate Random Forest, Ridge and XGBoost demand forecasts on a sales CSV.")
    parser.add_argument("csv", type=Path, help="Path to a CSV/TSV sales file")
    parser.add_argument("--store", help="Optional store ID/name to filter")
    parser.add_argument("--item", help="Optional product/item ID/name to filter")
    parser.add_argument("--date-col", help="Date column header; auto-detected by default")
    parser.add_argument("--sales-col", help="Sales/quantity column header; auto-detected by default")
    parser.add_argument("--date-format", choices=("auto", "mdy", "dmy", "ymd"), default="auto", help="Interpret ambiguous numeric dates")
    parser.add_argument("--store-col", help="Store column header")
    parser.add_argument("--item-col", help="Product/item column header")
    parser.add_argument("--horizon", type=int, default=7, help="Forecast days (default: 7)")
    args = parser.parse_args()
    output = run_csv_evaluation(args.csv, store=args.store, item=args.item, horizon=args.horizon,
                                date_col=args.date_col, sales_col=args.sales_col, date_format=args.date_format,
                                store_col=args.store_col, item_col=args.item_col)
    print(json.dumps(output, indent=2))


if __name__ == "__main__":
    main()
