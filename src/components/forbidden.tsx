import Link from "next/link";
import { MessagePage } from "./message-page";

export function Forbidden() {
  return (
    <MessagePage title="403: staff only">
      <p>This page is for clinic staff. Your account does not have the staff role.</p>
      <Link href="/dashboard" className="button">
        Go to my appointments
      </Link>
    </MessagePage>
  );
}
