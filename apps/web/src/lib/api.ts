import { apiErrorSchema } from "@medaxis/validation";

type ResponseSchema<T> = { parse: (input: unknown) => T };

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly requestId?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function apiRequest<T>(
  path: `/${string}`,
  schema: ResponseSchema<T>,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  const response = await fetch("/api/v1" + path, {
    ...options,
    credentials: "same-origin",
    headers,
  });
  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const error = apiErrorSchema.safeParse(body);
    throw new ApiError(
      response.status,
      error.success ? error.data.code : "HTTP_ERROR",
      error.success ? error.data.message : "The API request failed.",
      error.success ? error.data.requestId : undefined,
    );
  }
  return schema.parse(body);
}
