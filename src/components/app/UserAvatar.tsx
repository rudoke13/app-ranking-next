import Image from "next/image"

import { cn } from "@/lib/utils"
import { getInitials } from "@/lib/user/initials"

export type UserAvatarProps = {
  name: string
  src?: string | null
  fallbackLabel?: string
  size?: number | string
  sizes?: string
  priority?: boolean
  className?: string
}

export default function UserAvatar({
  name,
  src,
  fallbackLabel,
  size = 32,
  sizes,
  priority = false,
  className,
}: UserAvatarProps) {
  const initials = getInitials(name)
  const label = fallbackLabel?.trim() ? fallbackLabel : initials
  const normalizedSrc =
    src && (src.startsWith("http://") || src.startsWith("https://") || src.startsWith("data:"))
      ? src
      : null

  const sizeValue = typeof size === "number" ? `${size}px` : size
  const resolvedSizes =
    sizes ?? (typeof size === "number" ? `${size}px` : "(max-width: 768px) 40px, 48px")

  return (
    <div
      className={cn(
        "relative flex items-center justify-center overflow-hidden rounded-full bg-primary/10 text-xs font-semibold text-secondary-foreground dark:text-primary",
        className
      )}
      style={{ width: sizeValue, height: sizeValue }}
      aria-label={name}
      role="img"
    >
      {normalizedSrc ? (
        <Image
          src={normalizedSrc}
          alt={name}
          fill
          quality={60}
          priority={priority}
          sizes={resolvedSizes}
          className="object-cover"
        />
      ) : (
        <span>{label}</span>
      )}
    </div>
  )
}
