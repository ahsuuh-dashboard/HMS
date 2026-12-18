const apiOrigin = process.env.MEDAXIS_API_ORIGIN;
if (
  !apiOrigin ||
  !apiOrigin.startsWith("https://") ||
  new URL(apiOrigin).origin !== apiOrigin
) {
  throw new Error(
    "Set MEDAXIS_API_ORIGIN to the backend HTTPS origin without a trailing slash.",
  );
}

export const config = {
  framework: "vite",
  installCommand: "cd ../.. && npm ci",
  buildCommand:
    "cd ../.. && npm run build:shared && npm run build -w @medaxis/web",
  outputDirectory: "dist",
  rewrites: [
    { source: "/api/:path*", destination: apiOrigin + "/api/:path*" },
    { source: "/((?!api(?:/|$)|assets/|care/).*)", destination: "/index.html" },
  ],
};
