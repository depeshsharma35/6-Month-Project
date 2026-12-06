from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from fastapi.testclient import TestClient
from src.ml.api import app

client = TestClient(app)


def csv_file(text: str):
    return {"file": ("sales.csv", text.encode(), "text/csv")}


def test_upload_analysis_evaluation_and_report():
    rows = "date,store,product,quantity\n" + "\n".join(
        f"2025-01-{i:02d},North,Tea,{i}" for i in range(1, 16)
    )
    inspection = client.post("/demand/inspect", files=csv_file(rows))
    assert inspection.status_code == 200
    assert inspection.json()["suggested"]["sales"] == 3
    form = {
        "date_col": "date",
        "sales_col": "quantity",
        "store_col": "store",
        "item_col": "product",
        "store": "North",
        "item": "Tea",
        "horizon": "7",
    }
    analysis = client.post("/demand/analyze", files=csv_file(rows), data=form)
    assert analysis.status_code == 200
    payload = analysis.json()
    assert payload["rowCount"] == 15 and payload["analysis"]["forecast"]["horizon_days"] == 7
    evaluation = client.post("/demand/evaluate", files=csv_file(rows), data=form)
    assert evaluation.status_code == 200
    assert len(evaluation.json()["evaluation"]["scores"]) == 3
    report = client.post("/demand/report", files=csv_file(rows), data=form)
    assert report.status_code == 200 and report.json()["forecast"]["points"]


def test_flexible_tsv_mapping_and_bad_data_error():
    body = "When\tQty Sold\n03/04/2025\t4\n04/04/2025\t6\n"
    response = client.post(
        "/demand/analyze",
        files=csv_file(body),
        data={"date_col": "When", "sales_col": "Qty Sold", "date_format": "dmy"},
    )
    assert response.status_code == 200
    assert response.json()["minDate"] == "2025-04-03"
    bad = client.post("/demand/analyze", files=csv_file("foo,bar\na,b\n"), data={"date_col": "foo", "sales_col": "bar"})
    assert bad.status_code == 422
