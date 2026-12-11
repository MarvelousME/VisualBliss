import type { Metadata } from "next";
import "grapesjs/dist/css/grapes.min.css";
import "./globals.css";
import FancyTooltipLayer from "../components/ui/FancyTooltip";

export const metadata: Metadata = {
  title: "VisualBliss Studio",
  description: "Enterprise visual website engineering workspace"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        {children}
        <FancyTooltipLayer />
      </body>
    </html>
  );
}
