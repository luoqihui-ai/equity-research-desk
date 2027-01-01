import type { Metadata } from "next";
import "./design.css";
export const metadata: Metadata = {
  title: "金融投研 · 智能研究工作台",
  description: "从财务原表到同行对比，查看每一项研究成果的依据。",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
