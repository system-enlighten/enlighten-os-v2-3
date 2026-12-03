import React, {lazy, Suspense} from "react";
import ReactDOM from "react-dom/client";
import {StudioWorkspaceLoading} from "./WorkspaceActivity.jsx";

const Studio = lazy(() => import("./studio-entry.jsx"));
const isClientPortal = /^\/client\/?$/.test(window.location.pathname);

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <Suspense fallback={<StudioWorkspaceLoading fullHeight/>}>
      <Studio clientPortal={isClientPortal}/>
    </Suspense>
  </React.StrictMode>
);
