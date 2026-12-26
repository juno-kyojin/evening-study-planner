import "./index.css";
import { hydrateRoot } from "react-dom/client";
import { PAGES } from "./site/pages";

const View = (PAGES[location.pathname as keyof typeof PAGES] ?? PAGES["/"]).view, root = document.getElementById("root")!;
if (root.firstElementChild) hydrateRoot(root, <View />);
else void import("react-dom/client").then(({ createRoot }) => createRoot(root).render(<View />));
