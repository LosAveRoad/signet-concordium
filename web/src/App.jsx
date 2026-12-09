import React, { useCallback, useEffect, useState } from "react";
import LandingPage from "./components/LandingPage.jsx";
import ConsolePage from "./components/ConsolePage.jsx";
import DocsPage from "./components/DocsPage.jsx";

function resolveRoute(pathname) {
  if (pathname.startsWith("/console")) return "console";
  if (pathname.startsWith("/docs")) return "docs";
  return "landing";
}

export default function App() {
  const [route, setRoute] = useState(() => resolveRoute(window.location.pathname));

  useEffect(() => {
    const onPop = () => setRoute(resolveRoute(window.location.pathname));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const navigate = useCallback((to) => {
    const url = new URL(to, window.location.origin);
    window.history.pushState({}, "", url.pathname + url.search + url.hash);
    setRoute(resolveRoute(url.pathname));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  if (route === "console") return <ConsolePage navigate={navigate} />;
  if (route === "docs") return <DocsPage navigate={navigate} />;
  return <LandingPage navigate={navigate} />;
}
