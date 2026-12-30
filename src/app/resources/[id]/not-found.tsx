import Link from "next/link";
import { MessagePage } from "@/components/message-page";

export default function SlotNotFound() {
  return (
    <MessagePage title="404: this clinic slot does not exist">
      <p>The link may be wrong, or staff may have removed the slot.</p>
      <Link href="/resources" className="button">
        See all clinic slots
      </Link>
    </MessagePage>
  );
}
