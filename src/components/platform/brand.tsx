import { ScanLine } from "lucide-react";

export function Brand() {
  return (
    <div>
      <div className="brand">
        <ScanLine className="brand-mark" />
        <span>
          StampFlow<span className="text-primary">.</span>
        </span>
      </div>
      <p className="brand-tagline">A CUSTOMER FOR LIFE</p>
    </div>
  );
}
