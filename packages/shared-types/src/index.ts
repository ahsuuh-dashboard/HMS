export interface ApiErrorResponse {
  code: string;
  message: string;
  requestId: string;
}

export interface HealthResponse {
  status: "ok";
}

export interface ReadinessResponse {
  status: "ready" | "unavailable";
}
