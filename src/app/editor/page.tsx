"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { loadHtml } from "@/lib/storage";
import dynamic from "next/dynamic";
import "./editor-overrides.css";

const GrapesEditor = dynamic(() => import("@/components/GrapesEditor"), {
  ssr: false,
  loading: () => (
    <div className="flex items-center justify-center h-screen bg-zinc-950">
      <div className="text-zinc-400">Loading editor...</div>
    </div>
  ),
});

export default function EditorPage() {
  const [html, setHtml] = useState<string | null>(null);
  const router = useRouter();

  useEffect(() => {
    loadHtml().then((stored) => {
      if (!stored) {
        router.push("/");
        return;
      }
      setHtml(stored);
    });
  }, [router]);

  if (!html) return null;

  return <GrapesEditor initialHtml={html} />;
}
