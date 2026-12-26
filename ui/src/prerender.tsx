import { renderToString } from "react-dom/server";
import { PAGES } from "./site/pages";

export const pages = Object.values(PAGES).map(({ view: View, ...p }) => ({ ...p, html: renderToString(<View />) }));
