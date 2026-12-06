export const ENV = {
  get jwtSecret() {
    return (
      process.env.JWT_SECRET?.trim() ||
      (process.env.NODE_ENV === "production"
        ? ""
        : "demandiq-local-dev-jwt-secret-change-in-production")
    );
  },
  get databaseUrl() {
    return process.env.DATABASE_URL ?? "";
  },
  get adminEmail() {
    return process.env.ADMIN_EMAIL?.trim().toLowerCase() ?? "";
  },
  get isProduction() {
    return process.env.NODE_ENV === "production";
  },
  get port() {
    return Number(process.env.PORT || "3000");
  },
  get demandPythonPort() {
    return Number(process.env.DEMAND_PYTHON_PORT || "8000");
  },
  get pythonBin() {
    return process.env.PYTHON_BIN?.trim() ?? "";
  },
  get corsOrigin() {
    return process.env.CORS_ORIGIN?.trim() || "http://localhost:5173";
  },
};
