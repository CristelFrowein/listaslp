import { endpoint } from "../src/remote.mjs";

export function GET(request) {
  return endpoint(request);
}
