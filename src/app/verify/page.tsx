import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Title } from "@/components/ui";
import { normId } from "@/lib/crypto";
import { one } from "@/lib/rules";
import { getCredential } from "@/server/credentials";

export const metadata: Metadata = { title: "Verify a certificate" };

export default async function VerifyPage({ searchParams }: PageProps<"/verify">) {
  const raw = one((await searchParams).id);
  const id = raw ? normId(raw) : null;
  if (id && (await getCredential(id))) redirect(`/c/${id}`);
  return (
    <div className="mx-auto max-w-md">
      <Title sub="Type the ID printed on the certificate, or scan its QR code.">Verify a certificate</Title>
      {raw && <p role="alert" className="alert alert-bad mb-4">No certificate has the ID “{raw}”. Check it was typed right: it has 12 letters and digits.</p>}
      <form className="card flex gap-2">
        <label htmlFor="id" className="sr-only">Certificate ID</label>
        <input id="id" name="id" className="input" defaultValue={raw} placeholder="abcd-efgh-jkmn" required autoComplete="off" autoFocus />
        <button className="btn btn-primary shrink-0">Verify</button>
      </form>
    </div>
  );
}
