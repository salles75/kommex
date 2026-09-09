const { getDefaultConfig } = require("expo/metro-config");
const path = require("node:path");

const config = getDefaultConfig(__dirname);
const defaultResolveRequest = config.resolver.resolveRequest;

config.resolver.assetExts.push("wasm");
config.server.enhanceMiddleware = (middleware) => (request, response, next) => {
  response.setHeader("Cross-Origin-Embedder-Policy", "credentialless");
  response.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  return middleware(request, response, next);
};

// The contracts package publishes dist for production builds, while Metro
// consumes its TypeScript source during local monorepo development.
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === "@kommex/contracts") {
    return context.resolveRequest(
      context,
      path.resolve(__dirname, "../../packages/contracts/src/index.ts"),
      platform,
    );
  }
  if (defaultResolveRequest) {
    return defaultResolveRequest(context, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
