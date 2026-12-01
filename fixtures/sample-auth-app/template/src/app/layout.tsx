import type { ReactNode } from "react";
import "./styles.css";
export const metadata = { title: "Auth 与组织样板" };
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
