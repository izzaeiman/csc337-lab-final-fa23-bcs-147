import Link from "next/link";
import { MessagePage } from "@/components/message-page";

export default function NotFound() {
  return (
    <MessagePage title="404: page not found">
      <p>There is nothing at this address.</p>
      <Link href="/" className="button">
        Go to the home page
      </Link>
    </MessagePage>
  );
}
