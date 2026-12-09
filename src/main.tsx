import { lazy, Suspense } from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/dm-sans";
import "@fontsource/instrument-serif/400.css";
import "@fontsource/instrument-serif/400-italic.css";
import { Brand } from "./Brand";
import { Landing } from "./Landing";
import "./styles.css";

const privatePage = location.pathname === "/app" || location.pathname.startsWith("/app/");
const App = lazy(() => import("./App"));
if (privatePage) document.title = "Rio — Your conversation";

ReactDOM.createRoot(document.getElementById("root")!).render(
  privatePage ? (
    <Suspense
      fallback={
        <div className="app-loading" role="status">
          <Brand />
          <p>Opening your space…</p>
        </div>
      }
    >
      <App />
    </Suspense>
  ) : (
    <Landing />
  ),
);
