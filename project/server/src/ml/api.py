"""FastAPI transport for DemandIQ's shared Python data workflow."""
from __future__ import annotations

import csv
import io
import json
import math
import os
import tempfile
from itertools import islice
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import JSONResponse, Response

if __package__:
    from .demandiq_workbench import load_demand_dataset, run_workbench, answer_question
    from .demand_models import evaluate_models, forecast_with_model, MODEL_LABELS, DATE_ALIASES, SALES_ALIASES, STORE_ALIASES, ITEM_ALIASES, _find_column
else:
    from demandiq_workbench import load_demand_dataset, run_workbench, answer_question
    from demand_models import evaluate_models, forecast_with_model, MODEL_LABELS, DATE_ALIASES, SALES_ALIASES, STORE_ALIASES, ITEM_ALIASES, _find_column

app = FastAPI(title="DemandIQ data service", version="1.0.0")
MAX_UPLOAD_BYTES = 500 * 1024 * 1024
DATE_FORMATS = {"auto", "mdy", "dmy", "ymd"}


def _columns(headers: list[str]) -> dict:
    def index(value: str | None) -> int:
        return headers.index(value) if value in headers else -1
    def guess(aliases: tuple, kind: str):
        try: return index(_find_column(headers, None, aliases, kind))
        except ValueError: return -1
    return {"date": guess(DATE_ALIASES, "date"), "sales": guess(SALES_ALIASES, "sales"),
            "store": guess(STORE_ALIASES, "store"), "item": guess(ITEM_ALIASES, "item"), "dateFormat": "auto"}


def _read_upload(upload: UploadFile) -> tuple[Path, str]:
    name = Path(upload.filename or "sales.csv").name[:255]
    suffix = Path(name).suffix.lower()
    if suffix not in {".csv", ".tsv", ".txt"}:
        raise HTTPException(415, "Upload a CSV, TSV, or plain-text delimited sales file.")
    raw = upload.file.read(MAX_UPLOAD_BYTES + 1)
    if len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, f"The file exceeds the {MAX_UPLOAD_BYTES // (1024 * 1024)} MiB upload limit.")
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise HTTPException(400, "The file must use UTF-8 text encoding.") from error
    if not text.strip():
        raise HTTPException(400, "The selected file is empty.")
    handle = tempfile.NamedTemporaryFile(prefix="demandiq-", suffix=suffix, delete=False, mode="w", encoding="utf-8", newline="")
    try:
        handle.write(text)
        handle.close()
    except Exception:
        handle.close()
        Path(handle.name).unlink(missing_ok=True)
        raise
    return Path(handle.name), name


def _mapping(headers: list[str], date_col: str | None, sales_col: str | None,
             store_col: str | None, item_col: str | None, date_format: str) -> dict:
    if date_format not in DATE_FORMATS:
        raise HTTPException(422, "dateFormat must be auto, mdy, dmy, or ymd.")
    def selected(value: str | None) -> str | None:
        if value in (None, "", "-1"):
            return None
        if value not in headers:
            raise HTTPException(422, f"Mapped column {value!r} was not found in the uploaded file.")
        return value
    date, sales = selected(date_col), selected(sales_col)
    if date is None or sales is None or date == sales:
        raise HTTPException(422, "Choose different date and numeric sales/quantity columns.")
    store, item = selected(store_col), selected(item_col)
    if store in (date, sales):
        store = None
    if item in (date, sales, store):
        item = None
    return {"date_col": date, "sales_col": sales, "store_col": store, "item_col": item, "date_format": date_format}


def _write_temp(upload: UploadFile):
    path, name = _read_upload(upload)
    return path, name


def _run(path: Path, options: dict, store: str | None, item: str | None,
         horizon: int, stock: float, lead_days: int, service_z: float, run_models: bool = True) -> dict:
    try:
        return run_workbench(path, store=store, item=item, horizon=horizon,
                             current_stock=stock, lead_days=lead_days, service_z=service_z, run_models=run_models, **options)
    except (ValueError, OverflowError) as error:
        raise HTTPException(422, str(error)) from error


def _base_response(path: Path, filename: str, options: dict, store: str | None,
                   item: str | None, horizon: int, stock: float,
                   lead_days: int, service_z: float) -> dict:
    try:
        dataset = load_demand_dataset(path, **options)
        result = run_workbench(path, dataset=dataset, store=store, item=item, horizon=horizon,
                               current_stock=stock, lead_days=lead_days, service_z=service_z,
                               run_models=False, **options)
    except (ValueError, OverflowError) as error:
        raise HTTPException(422, str(error)) from error
    selected_store = result["selection"]["store"]
    selected_item = result["selection"]["item"]
    series = dataset.series_for(selected_store if dataset.store_column else None,
                                selected_item if dataset.item_column else None)
    daily = [{"date": day, "sales": value} for day, value in sorted(dataset.daily_totals.items())]
    return {
        "filename": filename, "headers": dataset.headers, "rowCount": dataset.row_count, "skippedRows": dataset.skipped_rows,
        "duplicateKeys": dataset.duplicate_keys, "totalSales": dataset.total_sales,
        "stores": dataset.stores, "items": dataset.items, "minDate": dataset.min_date,
        "maxDate": dataset.max_date, "daily": daily,
        "monthly": [{"month": month, "sales": value} for month, value in sorted(dataset.monthly_totals.items())],
        "storeTotals": dataset.store_totals, "itemTotals": dataset.item_totals,
        "measureLabel": dataset.measure_label, "dateColumn": dataset.date_column,
        "salesColumn": dataset.sales_column, "storeColumn": dataset.store_column,
        "itemColumn": dataset.item_column, "series": [point.__dict__ for point in series],
        "analysis": result,
    }


@app.get("/")
def root():
    return {"status": "ok", "service": "demandiq-python",
            "note": "Internal API used by the Node backend. Open the app at http://localhost:5173."}


@app.get("/favicon.ico", include_in_schema=False)
def favicon():
    return Response(status_code=204)


@app.get("/health")
@app.get("/demand/health")
def health():
    return {"status": "ok", "service": "demandiq-python"}


@app.post("/demand/inspect")
def inspect(file: UploadFile = File(...)):
    filename = Path(file.filename or "sales.csv").name[:255]
    suffix = Path(filename).suffix.lower()
    if suffix not in {".csv", ".tsv", ".txt"}:
        raise HTTPException(415, "Upload a CSV, TSV, or plain-text delimited sales file.")
    chunk_size = 65536
    raw = file.file.read(chunk_size)
    if not raw:
        raise HTTPException(400, "The selected file is empty.")
    text = None
    max_trim = 4 if len(raw) == chunk_size else 1
    for trim in range(max_trim):
        try:
            text = (raw[:-trim] if trim else raw).decode("utf-8-sig")
            break
        except UnicodeDecodeError:
            continue
    if text is None:
        raise HTTPException(400, "The file must use UTF-8 text encoding.")
    if not text.strip():
        raise HTTPException(400, "The selected file is empty.")
    stream = io.StringIO(text, newline="")
    sample = stream.read(8192)
    stream.seek(0)
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",\t;|")
    except csv.Error:
        dialect = csv.excel
    reader = csv.reader(stream, dialect)
    headers_row = next(reader, [])
    preview = list(islice(reader, 4))
    if not headers_row:
        raise HTTPException(400, "The file has no header row.")
    headers = [value.strip() or f"Column {index + 1}" for index, value in enumerate(headers_row)]
    return {"filename": filename, "headers": headers, "preview": preview, "delimiter": dialect.delimiter, "suggested": _columns(headers)}


@app.post("/demand/analyze")
def analyze(file: UploadFile = File(...), date_col: str | None = Form(None),
            sales_col: str | None = Form(None), store_col: str | None = Form(None),
            item_col: str | None = Form(None), date_format: str = Form("auto"),
            store: str | None = Form(None), item: str | None = Form(None),
            horizon: int = Form(7), stock: float = Form(0), lead_days: int = Form(7),
            service_z: float = Form(1.65)):
    path, filename = _write_temp(file)
    try:
        with path.open("r", encoding="utf-8-sig", newline="") as stream:
            sample = stream.read(8192); stream.seek(0)
            try: dialect = csv.Sniffer().sniff(sample, delimiters=",\t;|")
            except csv.Error: dialect = csv.excel
            headers = next(csv.reader(stream, dialect), [])
        options = _mapping(headers, date_col, sales_col, store_col, item_col, date_format)
        return _base_response(path, filename, options, store, item, horizon, stock, lead_days, service_z)
    finally:
        path.unlink(missing_ok=True)


@app.post("/demand/evaluate")
def evaluate(file: UploadFile = File(...), date_col: str | None = Form(None),
             sales_col: str | None = Form(None), store_col: str | None = Form(None),
             item_col: str | None = Form(None), date_format: str = Form("auto"),
             store: str | None = Form(None), item: str | None = Form(None), horizon: int = Form(7)):
    path, filename = _write_temp(file)
    try:
        headers = _headers(path)
        options = _mapping(headers, date_col, sales_col, store_col, item_col, date_format)
        dataset = load_demand_dataset(path, **options)
        points = dataset.series_for(store if dataset.store_column else None, item if dataset.item_column else None)
        try:
            evaluation = evaluate_models(points)
            forecast = forecast_with_model(points, horizon, evaluation.best_model)
        except ValueError as error:
            raise HTTPException(422, str(error)) from error
        return {"filename": filename, "store": store or "All stores", "item": item or "All products",
                "evaluation": evaluation.to_dict(), "forecast": {"horizon_days": horizon, **forecast},
                "selected_method_label": MODEL_LABELS[evaluation.best_model]}
    finally:
        path.unlink(missing_ok=True)


def _headers(path: Path) -> list[str]:
    with path.open("r", encoding="utf-8-sig", newline="") as stream:
        sample = stream.read(8192); stream.seek(0)
        try: dialect = csv.Sniffer().sniff(sample, delimiters=",\t;|")
        except csv.Error: dialect = csv.excel
        return next(csv.reader(stream, dialect), [])


@app.post("/demand/assistant")
def assistant(file: UploadFile = File(...), question: str = Form(...),
              date_col: str | None = Form(None), sales_col: str | None = Form(None),
              store_col: str | None = Form(None), item_col: str | None = Form(None),
              date_format: str = Form("auto"), store: str | None = Form(None),
              item: str | None = Form(None), horizon: int = Form(7), stock: float = Form(0),
              lead_days: int = Form(7), service_z: float = Form(1.65)):
    path, _ = _write_temp(file)
    try:
        options = _mapping(_headers(path), date_col, sales_col, store_col, item_col, date_format)
        result = _run(path, options, store, item, horizon, stock, lead_days, service_z, run_models=False)
        return {"answer": answer_question(question, result)}
    finally:
        path.unlink(missing_ok=True)


@app.post("/demand/report")
def report(file: UploadFile = File(...), date_col: str | None = Form(None),
           sales_col: str | None = Form(None), store_col: str | None = Form(None),
           item_col: str | None = Form(None), date_format: str = Form("auto"),
           store: str | None = Form(None), item: str | None = Form(None),
           horizon: int = Form(7), stock: float = Form(0), lead_days: int = Form(7),
           service_z: float = Form(1.65), model: str | None = Form(None)):
    path, _ = _write_temp(file)
    try:
        options = _mapping(_headers(path), date_col, sales_col, store_col, item_col, date_format)
        result = _run(path, options, store, item, horizon, stock, lead_days, service_z, run_models=bool(model))
        result["generated_at"] = __import__("datetime").datetime.now(__import__("datetime").timezone.utc).isoformat()
        return JSONResponse(result, headers={"Content-Disposition": 'attachment; filename="demandiq-demand-report.json"'})
    finally:
        path.unlink(missing_ok=True)
