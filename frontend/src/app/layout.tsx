import type { Metadata } from "next";
import { ThemeProvider } from "@/components/shared/ThemeProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "SyllabAI — Make room for a brighter way to learn",
  description: "Thoughtful tools for teachers and students to make learning feel more human, curious, and their own.",
  icons: {
    icon: "/icon.svg",
    shortcut: "/icon.svg",
    apple: "/icon.svg",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html:
              '(function(){try{var t=localStorage.getItem("syllabai-theme");document.documentElement.dataset.theme=t===\"dark\"?\"dark\":\"light\"}catch(e){document.documentElement.dataset.theme=\"light\"}}())',
          }}
        />
      </head>
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
