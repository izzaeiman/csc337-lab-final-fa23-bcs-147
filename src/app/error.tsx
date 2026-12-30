"use client";

import { MessagePage } from "@/components/message-page";

export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <MessagePage title="This page could not be loaded">
      <p>The booking service did not answer. Wait a moment, then try again.</p>
      <button type="button" className="button" onClick={() => retry()}>
        Try again
      </button>
    </MessagePage>
  );
}
