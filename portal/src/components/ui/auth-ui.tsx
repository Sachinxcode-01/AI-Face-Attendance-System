import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/*
 * Kept in auth-ui.tsx instead of card.tsx / button.tsx because Windows NTFS is
 * case-insensitive and existing dashboard routes import @/components/ui/Card and Button.
 */

const AuthCard = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      "rounded-[8px] border border-[var(--hairline)] bg-surface text-hi shadow-[0_1px_2px_rgba(0,0,0,0.24)] backdrop-blur-xl",
      className,
    )}
    {...props}
  />
));
AuthCard.displayName = "AuthCard";

const AuthCardHeader = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("flex flex-col space-y-1.5 p-6", className)}
    {...props}
  />
));
AuthCardHeader.displayName = "AuthCardHeader";

const AuthCardTitle = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLHeadingElement>
>(({ className, ...props }, ref) => (
  <h1
    ref={ref}
    className={cn(
      "font-[family-name:var(--font-poppins)] text-2xl font-bold leading-none tracking-[-0.2px] text-hi",
      className,
    )}
    {...props}
  />
));
AuthCardTitle.displayName = "AuthCardTitle";

const AuthCardDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <p
    ref={ref}
    className={cn("text-sm text-mid", className)}
    {...props}
  />
));
AuthCardDescription.displayName = "AuthCardDescription";

const AuthCardContent = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div ref={ref} className={cn("p-6 pt-0", className)} {...props} />
));
AuthCardContent.displayName = "AuthCardContent";

const AuthCardFooter = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("flex items-center p-6 pt-0", className)}
    {...props}
  />
));
AuthCardFooter.displayName = "AuthCardFooter";

const shadcnButtonVariants = cva(
  "inline-flex items-center justify-center whitespace-nowrap rounded-[6px] text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg0 disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98]",
  {
    variants: {
      variant: {
        default:
          "bg-gradient-to-r from-accent to-accent2 text-[#050507] font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.24)] hover:opacity-95",
        outline:
          "border border-[var(--hairline)] bg-surface text-hi hover:border-white/25 hover:bg-white/[0.06]",
        ghost: "text-mid hover:bg-white/[0.06] hover:text-hi",
        link: "text-accent underline-offset-4 hover:text-accent2 hover:underline",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-9 rounded-[6px] px-3",
        lg: "h-11 px-6 text-[14px] font-semibold",
        icon: "h-10 w-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ShadcnButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof shadcnButtonVariants> {
  asChild?: boolean;
}

const ShadcnButton = React.forwardRef<HTMLButtonElement, ShadcnButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(shadcnButtonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  },
);
ShadcnButton.displayName = "ShadcnButton";

export {
  AuthCard as Card,
  AuthCardHeader as CardHeader,
  AuthCardFooter as CardFooter,
  AuthCardTitle as CardTitle,
  AuthCardDescription as CardDescription,
  AuthCardContent as CardContent,
  ShadcnButton as Button,
  shadcnButtonVariants as buttonVariants,
};
