import React, {lazy, Suspense} from "react";
import ReactDOM from "react-dom/client";

const Studio = lazy(() => import("./studio-entry.jsx"));
const isClientPortal = /^\/client\/?$/.test(window.location.pathname);

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <Suspense fallback={<p role="status">Loading Enlighten…</p>}>
      <Studio clientPortal={isClientPortal}/>
    </Suspense>
  </React.StrictMode>
);
