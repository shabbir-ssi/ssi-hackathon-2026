import type { ButtonHTMLAttributes, ReactNode } from "react";

/** Buttons: primary (accent), secondary (outline) and quiet (text). All give a small press response. */
const VARIANTS = {
  primary: "bg-accent text-on-accent shadow-sm hover:opacity-90 disabled:opacity-50",
  secondary:
    "border border-line bg-surface text-fg hover:border-line-strong hover:bg-sunken disabled:opacity-50",
  quiet: "text-accent hover:underline disabled:opacity-50",
} as const;

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof VARIANTS;
  children: ReactNode;
}

export const buttonClass = (variant: keyof typeof VARIANTS = "primary") =>
  `inline-flex min-h-10 items-center justify-center gap-2 rounded-md px-4 text-sm font-medium transition-[background-color,border-color,opacity,transform] duration-150 ease-out active:scale-[0.97] disabled:pointer-events-none motion-reduce:active:scale-100 ${VARIANTS[variant]}`;

export function Button({
  variant = "primary",
  className = "",
  children,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button type={type} className={`${buttonClass(variant)} ${className}`} {...rest}>
      {children}
    </button>
  );
}
