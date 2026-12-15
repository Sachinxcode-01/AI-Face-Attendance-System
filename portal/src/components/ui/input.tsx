import * as React from "react";
import { cn } from "@/lib/utils";

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          "flex h-10 w-full rounded-[6px] border border-[var(--hairline)] bg-surface px-3 py-2 text-sm text-hi shadow-[0_1px_2px_rgba(0,0,0,0.18)] transition-colors placeholder:text-faint hover:border-white/20 focus-visible:border-accent focus-visible:bg-panel/80 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = "Input";

export { Input };
