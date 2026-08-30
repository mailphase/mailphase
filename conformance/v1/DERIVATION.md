# How the corpus v1 goldens were derived

Every byte in `goldens/` was authored by hand from `research/mailphase-product-doctrine.md` and
the standards that doctrine cites. No Mailphase code exists, none was written to produce these
bytes, and no golden is a snapshot of any implementation's output.

This document exists because a golden is only useful if a maintainer can reconstruct *why* it says
what it says. Each rule below carries one of three authority marks:

| Mark | Meaning |
|---|---|
| **[D]** | Fixed by the Product Doctrine. The rule restates it; the citation is exact. |
| **[N]** | Fixed by a standard the doctrine cites, where the doctrine defers to it. |
| **[C]** | **Chosen by the corpus.** The doctrine is silent, the golden had to say something, and this is what it says. A **[C]** rule is authored test authority, not product doctrine — a future milestone may change it, but only deliberately, by editing goldens and bumping the corpus, never by an implementation quietly disagreeing. |

Anything marked **[C]** is a place where implementation freedom was closed by this corpus rather
than by the frozen product. There are 19 of them and they are listed in full. If you disagree with
one, argue with this file — do not "fix" a golden to match code.

Cases whose *expectation* rests on an unresolved question in the authority itself are a different
matter and are recorded in `CONTRADICTIONS.md`.

---

## A. Headers

- **A1 [D]** Header order is exactly §9.5: `Date, From, Sender, Reply-To, To, Cc, Message-ID,
  In-Reply-To, References, Subject, MIME-Version, Content-Type, Content-Transfer-Encoding,
  List-Unsubscribe, List-Unsubscribe-Post, [other List-*], Auto-Submitted, X-Priority, Importance,
  Priority, [custom headers in insertion order]`. `Bcc` never appears in a transmitted projection
  (§12.1). `Return-Path` and `Received` are never generated (§9.5).
- **A2 [C]** MIME **part** headers are ordered `Content-Type, Content-Transfer-Encoding,
  Content-Disposition, Content-ID, Content-Description`. §9.5 governs message headers only; this
  ordering is taken from the relative order of the same names in the §6.4 reserved-name list.
- **A3 [C]** `Content-Type: …; name="<ascii-fallback>"` is emitted for every attachment under the
  `compat` and `legacy` profiles, including when the filename is pure ASCII. §8.4's compat row
  emits `name` unconditionally; the frozen catalog's note on `file.01` ("filename= only; no
  filename\* needed") is read as being about `filename*`, not about `name`. The `strict` profile
  emits neither `name` nor `filename`.
- **A4 [C]** `filename*` is emitted only when the ASCII fallback differs from the caller's
  filename. When they are equal it carries no information, and §8.4's stated purpose for it is to
  be "the more expressive" parameter.
- **A5 [D]** `MIME-Version: 1.0` appears once, on the message, never on a part. **[N]** RFC 2045 §4.
- **A6 [D]** Encoded-words are used only in unstructured and phrase positions, never in an
  addr-spec and never in a parameter value — except under the `legacy` filename profile, which
  §8.4 documents as deliberately non-conformant.
- **A7 [C]** A display name is emitted as a quoted-string whenever any character in it is outside
  RFC 5322 `atext` plus SPACE; `\` and `"` inside it are backslash-escaped. Otherwise it is emitted
  bare. `uni.02`, `addr.01` and `addr.02` pin this.

## B. Bodies

- **B1 [D]** Line endings are always CRLF and the charset is always UTF-8 (§9.1). LF-only input and
  lone CR input are normalized; a bare CR is never emitted (`eol.01`, `eol.02`).
- **B2 [D]** No preamble and no epilogue are emitted around multipart bodies. Determinism (§9.2)
  admits no unspecified filler.
- **B3 [C]** **The emitted body always ends with exactly one CRLF**, whether or not the caller's
  content ended with a newline, and a caller's trailing newline is not duplicated. §9.1 fixes CRLF
  but not the terminal rule; `eol.03` exists precisely to pin it, and the frozen catalog calls the
  behaviour "explicit and stable" without saying which.
- **B4 [D]** Caller content is otherwise passed through unchanged: no trimming, no case-folding, no
  HTML rewriting, no generated plain text (§5.3, §5.2).

## C. Boundaries

- **C1 [C, contested reading]** Under `deterministicContext`, the boundary **value** is literally
  `--mp-b0`, `--mp-b1`, … so a delimiter line reads `----mp-b0` and the terminator `----mp-b0--`.
  §9.1 describes `newBoundary(path)` as *returning* a string and gives `defaultContext`'s as
  "`--mp` + 24 hex characters"; §9.2 and §22.1 say `deterministicContext` "generates boundaries
  `--mp-b0`, `--mp-b1`, …". The parallel that decides it: the same sentences give the Message-ID as
  the bare token `mp-000001@example.com`, matching §9.1's "bare token, no angle brackets", so both
  are quoted in their returned form rather than their rendered form. The alternative reading —
  that `--mp-b0` is the *delimiter line* and the value is `mp-b0` — is plausible and would change
  every multipart golden by two hyphens. It is recorded as `CORPUS-AMBIGUITY-001`.
- **C2 [C]** The boundary parameter is always quoted: `boundary="--mp-b0"`. A value beginning with
  `-` is a legal token, but quoting it removes any question.
- **C3 [D]** Boundaries are assigned in traversal order (§9.1 `newBoundary(path)`, §22.1), which
  `bnd.01` pins as pre-order: the outermost multipart is `--mp-b0`.

## D. Transfer encodings

- **D1 [D]** Default `sevenBitSafe` (§9.3): a text part uses `quoted-printable` when it contains a
  non-ASCII octet or a line that would exceed 998 octets, and `7bit` otherwise.
- **D2 [C]** "Text part" means a part whose media type has top-level type `text`. Everything else,
  including `application/ics`, is a binary part and uses base64. §9.3 says "text parts" and "binary
  parts" without defining the split.
- **D3 [D]** Binary parts use base64 at 76 columns (§9.3). **[N]** RFC 4648 for the alphabet and
  padding.
- **D4 [C]** `Content-Transfer-Encoding` is emitted explicitly on every part, including multipart
  parts, where it is `7bit`. §9.5 places it in the canonical order and §10.3 signs it by default,
  so a part that omitted it would be signing an absent header.
- **D5 [C]** Quoted-printable is packed to the RFC 2045 maximum: a soft-broken line carries 75
  content characters followed by `=`, for 76 total, and an `=XX` triplet is never split across a
  soft break. `cte.05` pins this at 1200 octets = 16 × 75.
- **D6 [C]** `preferEightBit` emits the body as raw UTF-8 with `Content-Transfer-Encoding: 8bit`
  (`cte.06`).

## E. Encoded-words

- **E1 [D]** Charset is always `UTF-8`; the encoding is `B` or `Q`, whichever produces the shorter
  encoded text, ties going to `Q` (§6.6). `uni.01` and `file.04` both pin a `B` win.
- **E2 [D]** Encoded-words are chunked to ≤ 75 characters **on character boundaries before
  encoding**, never splitting a multi-octet character (§6.6, **[N]** RFC 2047 §2). For `B`, the
  budget is 75 − 10 (`=?UTF-8?B?`) − 2 (`?=`) = 63 characters, rounded down to a multiple of 4,
  so 60 base64 characters, so 45 source octets. `uni.03` pins 15 three-octet characters per word.
- **E3 [C]** Adjacent encoded-words are separated by a fold (CRLF SP), which **[N]** RFC 2047 §5
  requires to be linear-white-space and which decoders discard.

## F. Folding

- **F1 [D]** Soft limit 78 octets, hard limit 998 octets, both excluding the terminating CRLF;
  folds are inserted only at legal FWS positions (§6.6, **[N]** RFC 5322 §2.1.1).
- **F2 [C]** Folding is greedy: each line takes the longest prefix that fits within 78 octets and
  ends at a legal fold point. Continuation lines begin with a single SPACE.
- **F3 [D]** A value that cannot be brought under 998 octets at any legal fold point throws
  `MP_UNFOLDABLE_HEADER` — it is never truncated and never stripped (§6.6, `fold.03`).
- **F4 [C]** **A fold is never inserted immediately after the field name's colon.** The first
  candidate fold point is the one after the first token of the value. Consequence: a line may
  exceed the 78 soft limit when the first token itself does not fit, as in `uni.03` (81 octets) —
  legal, because 78 is a soft limit and 998 is not exceeded.
- **F5 [C]** There is no interior fold point inside a parameter value, so a single long parameter
  produces a single long line (`file.05`, 318 octets). RFC 2231 parameter continuations
  (`filename*0*=`) are **not** used; the doctrine never mentions them.

## G. Addresses

- **G1 [D]** Non-ASCII domains are emitted as A-labels; a non-ASCII local-part is emitted as UTF-8,
  never punycoded, never transliterated, and adds the SMTPUTF8 requirement (§6.2, §9.4).
- **G2 [D]** Envelope and headers are computed independently; `To:` and `Cc:` render what the
  caller wrote, including duplicates (§11.4).
- **G3 [D]** `undisclosedRecipients: true` emits exactly `To: undisclosed-recipients:;` (§12.4).

## H. Date and identity

- **H1 [C]** The `Date` value is rendered `Thu, 01 Jan 2026 00:00:00 +0000`: day-of-week present,
  day-of-month zero-padded to two digits, numeric `+0000` zone. **[N]** RFC 5322 §3.3 permits one
  or two digits and §4.3 deprecates the alphabetic zone names; the doctrine fixes the timezone
  (`utc`) but not the rendering.
- **H2 [D]** Under `deterministicContext`, Message-IDs are minted from a counter as
  `mp-000001@example.com` and emitted inside angle brackets (§9.1, §22.1). A caller-supplied id is
  a bare token and is preserved verbatim (`mid.02`).

## I. Input representation

- **I1 [C]** A mailbox appears in a case's `input` either structurally, as
  `{"address": …, "name": …}`, or as `{"raw": "…"}` for the narrow string reader of §6.2. §6.2
  requires both forms to be accepted by exactly one grammar; `uni.02` and `addr.01` assert the
  same emitted bytes from the two forms.
- **I2 [C]** `allowQuotedLocalPart` is a top-level field of the message input, beside
  `undisclosedRecipients`. §6.2 names it "a message-policy flag" without saying where it lives.
- **I3 [C]** Body content in `input` uses `\n`, not `\r\n`. Normalization to CRLF is mandatory
  (B1), so this exercises it rather than pre-empting it.
- **I4 [D]** Attachment sources are replayable and never remote: a source is exactly one of a
  corpus fixture reference, inline text, or inline base64. There is no path and no URL, because
  Mailphase never fetches one (§8.5) and because a corpus that read the host filesystem would not
  be language-neutral.

## J. Fixture choices

Where the frozen catalog describes a semantic but not the incidental data that exercises it, the
smallest deterministic fixture was chosen. These are test data, not product decisions.

- `invoice-日本-2026.pdf` (`file.02`–`file.04`) deliberately uses characters with **no canonical
  decomposition**, so its ASCII fallback is identical under either reading of §8.4 step 1. See
  `CONTRADICTION-002`.
- `dkim.02` and `dkim.03` deliberately carry **every header of the §10.3 base `h=` list**, so their
  expectations do not depend on whether `h=` names headers a message does not have. See
  `CORPUS-AMBIGUITY-005`.
- `file.06`'s control character is **U+0007**, not CR or LF: CR and LF in a filename are the
  injection class, and that is `inj.04`.
- `octets-256.bin` is every octet value 0x00–0xFF exactly once, so a base64 encoder cannot pass by
  accident on a narrower alphabet.
- `mime.11` uses **two** attachments so that the `mixed` level survives; with one attachment §7.2's
  empty-level collapse would replace it. See `CORPUS-GAP-001`.

## K. What was deliberately not done

- No golden was produced by running any encoder, serializer or Mailphase prototype. Base64 payloads
  are RFC 4648 encodings of committed fixture bytes, and RFC 4648 has no implementation freedom
  beyond line breaking, which rule D3 fixes.
- No quoted-printable output was produced by a library codec. The QP goldens are short by
  construction (`cte.02`, `cte.03`) or uniform by construction (`cte.05`) so that they can be read
  and checked by hand.
- No DKIM signature was computed and no key material appears anywhere in the corpus. `dkim.02`
  asserts *canonicalization*, which RFC 6376 §3.4.2 and §3.4.4 define completely; `dkim.01`,
  `dkim.03` and `dkim.04` assert properties, not signatures.
- No golden was adjusted to make anything pass. There is nothing to pass yet.
