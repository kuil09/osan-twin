// hls.js publishes its TypeScript declarations only on the main export.
// Playback here uses only the common APIs from the light build.
declare module "hls.js/light" {
  export { default } from "hls.js";
}
