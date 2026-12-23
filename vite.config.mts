import { dirname, resolve } from "path";
import { fileURLToPath } from "node:url";
import checker from "vite-plugin-checker";

const rootDir = dirname(fileURLToPath(import.meta.url));

export default {
  plugins: [
    checker({
      typescript: true,
      eslint: {
        lintCommand: 'eslint "src/**/*.{ts,tsx}"',
        // flat config required for eslint v9
        // https://github.com/fi3ework/vite-plugin-checker/issues/418
        useFlatConfig: true,
      },
    }),
  ],
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    include: ["src/test/**/*.test.{ts,tsx}", "src/test/**/*.spec.{ts,tsx}"],
    setupFiles: [resolve(rootDir, "src/test/setupConsole.ts")],
  },
  build: {
    lib: {
      entry: resolve(rootDir, "src/extension.ts"),
      formats: ["cjs"],
      fileName: () => "extension.js",
    },
    outDir: "out",
    rollupOptions: {
      external: [
        "vscode",
        "path",
        "fs",
        "fs/promises",
        "os",
        "util",
        "events",
        "stream",
        "stream/promises",
        "zlib",
        "buffer",
        "url",
        "child_process",
        "assert",
        "crypto",
        "tls",
        "net",
        "dns",
        "constants",
        "timers",
        "dgram",
        "node:events",
        "node:stream",
        "node:url",
        "node:os",
        "pg",
        "pg-query-stream",
        "mock-aws-s3",
        "aws-sdk",
        "nock",
      ],
      output: {
        globals: {
          vscode: "vscode",
        },
      },
    },
    minify: false,
  },
};
