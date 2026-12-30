import { STUDENT } from "@/lib/student";

export function Footer() {
  return (
    <footer className="border-t border-line bg-white">
      <div className="mx-auto flex max-w-5xl flex-wrap justify-between gap-x-8 gap-y-1 px-4 py-5 text-sm sm:px-6">
        <p>
          <strong>{STUDENT.name}</strong>, {STUDENT.regNo}
        </p>
        <p className="text-muted">CSC337 Advanced Web Technologies, Lab Final</p>
      </div>
    </footer>
  );
}
