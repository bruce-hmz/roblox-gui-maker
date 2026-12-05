import type { AnchorHTMLAttributes, ReactNode } from "react";

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  href: string | { pathname?: string };
  children?: ReactNode;
  prefetch?: boolean;
  replace?: boolean;
  scroll?: boolean;
};

export default function Link({ href, children, prefetch: _p, replace: _r, scroll: _s, ...rest }: LinkProps) {
  const resolved = typeof href === "string" ? href : (href?.pathname ?? "/");
  return (
    <a href={resolved} {...rest}>
      {children}
    </a>
  );
}
