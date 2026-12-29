import type { Theme } from "vitepress";
// Without the bundled web font: the site uses the same system fonts as the app.
import DefaultTheme from "vitepress/theme-without-fonts";
import "./style.css";

export default DefaultTheme satisfies Theme;
