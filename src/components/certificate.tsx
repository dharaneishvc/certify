import QRCode from "qrcode";
import { fmtId } from "@/lib/crypto";
import { longDate } from "@/lib/rules";
import type { Doc } from "@/lib/types";
import { certUrl } from "@/server/credentials";

/** Longer text gets smaller letters, so it never needs more room than `chars` letters at the full size. A line break counts as a line. */
function fit(text: string, size: number, chars: number) {
  const length = text.length + 60 * (text.split("\n").length - 1);
  return { fontSize: `${(size * Math.min(1, Math.sqrt(chars / length))).toFixed(2)}cqi` };
}

/** The certificate as printed. All of it but the logo comes from the signed document, so it shows what was signed. */
export async function Certificate({ doc, logo, stamp }: { doc: Doc; logo: string | null; stamp?: string }) {
  const qr = await QRCode.toString(certUrl(doc.id), { type: "svg", margin: 0, errorCorrectionLevel: "M" });
  return (
    <div className={`cert ${stamp ? "cert-stamp" : ""}`} data-stamp={stamp} style={{ ["--accent" as string]: doc.accent }}>
      <div className="cert-frame">
        <div className="flex flex-col items-center gap-[1cqi]">
          {/* eslint-disable-next-line @next/next/no-img-element -- the organisation's own uploaded logo */}
          {logo && <img src={logo} alt="" className="cert-logo" />}
          <p className="cert-issuer" style={fit(doc.issuer.name + (doc.issuer.within ?? ""), 1.9, 120)}>{doc.issuer.name}{doc.issuer.within && <><br /><span className="normal-case tracking-normal">{doc.issuer.within}</span></>}</p>
        </div>
        <h2 className="cert-title" style={fit(doc.title, 4.4, 40)}>{doc.title}</h2>
        <div className="flex flex-col items-center gap-[1cqi]">
          <p className="cert-to">This is presented to</p>
          <p className="cert-name" style={fit(doc.recipient.name, 5, 32)}>{doc.recipient.name}</p>
        </div>
        {doc.body && <p className="cert-body" style={fit(doc.body, 1.85, 350)}>{doc.body}</p>}
        <div className="cert-foot">
          <div className="text-left">
            <p>Issued {longDate(doc.issuedOn)}</p>
            {doc.expiresOn && <p>Valid until {longDate(doc.expiresOn)}</p>}
            <p>ID <code>{fmtId(doc.id)}</code></p>
          </div>
          <div className="flex min-w-0 flex-1 justify-center gap-[2cqi]">
            {doc.signatories.map((s, n) => (
              <div key={n} className="cert-sign"><p className="font-semibold">{s.name}</p><p>{s.title}</p></div>
            ))}
          </div>
          <div className="cert-qr" role="img" aria-label="QR code to verify this certificate" dangerouslySetInnerHTML={{ __html: qr }} />
        </div>
      </div>
    </div>
  );
}
