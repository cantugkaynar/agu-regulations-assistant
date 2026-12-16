import { Suspense } from "react";
import AuthForm from "./AuthForm";

export default function LoginPage() {
  return (
    <div className="mx-auto w-full max-w-md px-4 py-12">
      <Suspense>
        <AuthForm />
      </Suspense>
    </div>
  );
}
