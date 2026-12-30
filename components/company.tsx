/** The company with its logo, or its first letter until there is one. */
export function Company({ name, logo }: { name: string; logo: string | null }) {
  return <span data-company=""><span aria-hidden="true">{logo ? <img src={logo} alt="" /> : name.trim().slice(0, 1).toUpperCase()}</span><span>{name}</span></span>;
}
