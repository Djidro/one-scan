import { useId, useState, type ComponentProps } from "react";
import { generatePassword } from "@/lib/auth-security";

/** Password field with show/hide and an optional "suggest" button. The
 * buttons sit outside the <label> so they don't change the input's name. */
export function PasswordInput({ label, suggest, ...props }: ComponentProps<"input"> & { label: string; suggest?: boolean }) {
  const id = useId();
  const [show, setShow] = useState(false);
  const link = "text-xs text-muted-foreground underline underline-offset-4";
  return (
    <div className="grid gap-1">
      <label>{label}<input {...props} id={id} type={show ? "text" : "password"} autoCapitalize="none" spellCheck={false} /></label>
      <div className="flex justify-end gap-4">
        {suggest && (
          <button type="button" className={link + " mr-auto"} onClick={() => {
            const input = document.getElementById(id) as HTMLInputElement;
            input.value = generatePassword();
            setShow(true); // so it can be read and saved
          }}>Suggest a strong password</button>
        )}
        <button type="button" className={link} aria-controls={id} onClick={() => setShow((s) => !s)}>
          {show ? "Hide" : "Show"} {label.toLowerCase()}
        </button>
      </div>
    </div>
  );
}
