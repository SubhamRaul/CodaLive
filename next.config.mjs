/** @type {import("next").NextConfig} */
const nextConfig = {
  webpack(config, { isServer }) {
    if (!isServer) {
      // Use the Monaco instance loaded by CodeEditor instead of bundling a second copy.
      config.externals.push({
        "monaco-editor/esm/vs/editor/editor.api.js": "window monaco",
      });
    }
    return config;
  },
};

export default nextConfig;
