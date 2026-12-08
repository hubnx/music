// Vite's `?url` imports, declared here rather than through vite/client's types, which would reach the main process's code too.
declare module "*.svg?url" {
  const url: string;
  export default url;
}
