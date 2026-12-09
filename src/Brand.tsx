import { version } from "../package.json";

export function Brand() {
  return (
    <span className="brand">
      <img src="/rio-parrot.png" alt="" width="48" height="48" />
      <span className="brand-name">rio</span>
      <span className="version-pill">v{version}</span>
    </span>
  );
}
