export type DailyPoint = { date: string; sales: number };
export type ColumnMapping = {
  date: number;
  sales: number;
  store: number;
  item: number;
  dateFormat: "auto" | "mdy" | "dmy" | "ymd";
};
export type CsvInspection = {
  filename: string;
  headers: string[];
  preview: string[][];
  delimiter: string;
  suggested: ColumnMapping;
};
export type DemandData = {
  filename: string;
  headers: string[];
  rowCount: number;
  skippedRows: number;
  duplicateKeys: number;
  totalSales: number;
  stores: string[];
  items: string[];
  minDate: string;
  maxDate: string;
  daily: DailyPoint[];
  monthly: Array<{ month: string; sales: number }>;
  storeTotals: Record<string, number>;
  itemTotals: Record<string, number>;
  measureLabel: string;
  dateColumn: string;
  salesColumn: string;
  storeColumn?: string;
  itemColumn?: string;
  series: DailyPoint[];
};
export type ModelScore = {
  name: string;
  label: string;
  validationWape: number | null;
  mae: number;
  rmse: number;
  wape: number | null;
  bias: number;
};
export type ModelEvaluation = {
  bestModel: string;
  scores: ModelScore[];
  trainCount: number;
  validationCount: number;
  testCount: number;
  validationStart: string;
  validationEnd: string;
  testStart: string;
  testEnd: string;
};
export type Analysis = {
  dataset: Record<string, any>;
  selection: { store: string; item: string; observations: number };
  evaluation: ModelEvaluation | null;
  evaluation_note: string;
  selected_method: string | null;
  selected_method_label: string;
  forecast: { horizon_days: number; mean: number; deviation: number; points: DailyPoint[] };
  inventory: {
    current_stock: number;
    lead_days: number;
    service_level_z: number;
    daily_forecast_mean: number;
    safety_stock: number;
    reorder_point: number;
    recommended_order: number;
    status: string;
  } | null;
  assumptions: string[];
};
export type AnalysisResponse = DemandData & { analysis: Analysis };
export type EvaluationResponse = {
  evaluation: ModelEvaluation;
  forecast: Analysis["forecast"];
  selected_method_label: string;
};

function baseForm(file: File, mapping: ColumnMapping, headers: string[]) {
  const form = new FormData();
  form.append("file", file);
  const append = (key: string, index: number) =>
    form.append(key, index >= 0 && headers[index] ? headers[index] : "-1");
  append("date_col", mapping.date);
  append("sales_col", mapping.sales);
  append("store_col", mapping.store);
  append("item_col", mapping.item);
  form.append("date_format", mapping.dateFormat);
  return form;
}

async function post<T>(path: string, body: FormData): Promise<T> {
  const response = await fetch(`/api/demand/${path}`, {
    method: "POST",
    body,
    credentials: "include",
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.detail || `Demand analysis failed (${response.status}).`);
  return payload as T;
}

export async function inspectFile(file: File): Promise<CsvInspection> {
  const form = new FormData();
  form.append("file", file);
  return post("inspect", form);
}

export async function analyzeFile(
  file: File,
  mapping: ColumnMapping,
  headers: string[],
  options: { store?: string; item?: string; horizon?: number; stock?: number; leadDays?: number; service?: number } = {},
) {
  const body = baseForm(file, mapping, headers);
  if (options.store) body.append("store", options.store);
  if (options.item) body.append("item", options.item);
  body.append("horizon", String(options.horizon ?? 7));
  body.append("stock", String(options.stock ?? 0));
  body.append("lead_days", String(options.leadDays ?? 7));
  body.append("service_z", String(options.service ?? 1.65));
  return post<AnalysisResponse>("analyze", body);
}

export async function evaluateFile(
  file: File,
  mapping: ColumnMapping,
  headers: string[],
  store: string,
  item: string,
  horizon: number,
) {
  const body = baseForm(file, mapping, headers);
  body.append("store", store);
  body.append("item", item);
  body.append("horizon", String(horizon));
  const raw = await post<any>("evaluate", body);
  const e = raw.evaluation;
  return {
    ...raw,
    evaluation: {
      bestModel: e.best_model,
      trainCount: e.train_count,
      validationCount: e.validation_count,
      testCount: e.test_count,
      validationStart: e.validation_start,
      validationEnd: e.validation_end,
      testStart: e.test_start,
      testEnd: e.test_end,
      scores: e.scores.map((x: any) => ({ ...x, validationWape: x.validation_wape })),
    },
    forecast: { ...raw.forecast, points: raw.forecast.points },
  } as EvaluationResponse;
}

export async function askFile(
  file: File,
  mapping: ColumnMapping,
  headers: string[],
  question: string,
  store: string,
  item: string,
  horizon: number,
  stock: number,
  leadDays: number,
  service: number,
) {
  const body = baseForm(file, mapping, headers);
  body.append("question", question);
  body.append("store", store);
  body.append("item", item);
  body.append("horizon", String(horizon));
  body.append("stock", String(stock));
  body.append("lead_days", String(leadDays));
  body.append("service_z", String(service));
  return post<{ answer: string }>("assistant", body);
}

export async function reportFile(
  file: File,
  mapping: ColumnMapping,
  headers: string[],
  options: { store: string; item: string; horizon: number; stock: number; leadDays: number; service: number; model?: string },
) {
  const body = baseForm(file, mapping, headers);
  Object.entries({
    store: options.store,
    item: options.item,
    horizon: options.horizon,
    stock: options.stock,
    lead_days: options.leadDays,
    service_z: options.service,
    model: options.model || "",
  }).forEach(([key, value]) => body.append(key, String(value)));
  const response = await fetch("/api/demand/report", {
    method: "POST",
    body,
    credentials: "include",
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.detail || `Report export failed (${response.status}).`);
  return payload;
}
