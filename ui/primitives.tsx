import type { ButtonHTMLAttributes, InputHTMLAttributes } from "react";

export type ButtonVariant = "default" | "secondary" | "outline" | "ghost";
export type ButtonSize = "default" | "sm" | "icon";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
	variant?: ButtonVariant;
	size?: ButtonSize;
}

export function Button({ variant = "default", size = "default", type = "button", className, ...props }: ButtonProps) {
	const classes = ["spec-btn", `spec-btn--${variant}`, `spec-btn--${size}`, className].filter(Boolean).join(" ");
	return <button type={type} className={classes} {...props} />;
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {}

export function Input({ className, type = "text", ...props }: InputProps) {
	const classes = ["spec-input", className].filter(Boolean).join(" ");
	return <input type={type} className={classes} {...props} />;
}
