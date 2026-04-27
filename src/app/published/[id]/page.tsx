"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";

export default function PublishedPage() {
  const params = useParams();
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const id = params.id as string;
    fetch(`/api/pages/${id}`)
      .then((res) => {
        if (!res.ok) throw new Error("Page not found");
        return res.text();
      })
      .then(setHtml)
      .catch((err) => setError(err.message));
  }, [params.id]);

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-950">
        <div className="text-center">
          <h1 className="text-2xl font-bold text-white mb-2">Page not found</h1>
          <p className="text-zinc-400 mb-4">This published page doesn&apos;t exist.</p>
          <a href="/" className="text-indigo-400 hover:text-indigo-300">
            Go back home
          </a>
        </div>
      </div>
    );
  }

  if (!html) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-950">
        <div className="text-zinc-400">Loading...</div>
      </div>
    );
  }

  return (
    <iframe
      srcDoc={html}
      className="w-full h-screen border-0"
      title="Published Page"
    />
  );
}
