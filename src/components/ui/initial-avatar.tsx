/** First letter of the last word of a name ("Nguyễn Thị Lan" → "L"). Decorative: the name is written beside it. */
export default function InitialAvatar({ name, large = false }: { name: string; large?: boolean }) {
  const letter = name.trim().split(/\s+/).at(-1)?.charAt(0).toLocaleUpperCase("vi-VN") || "?";
  return <span className="ui-avatar" data-size={large ? "large" : undefined} aria-hidden="true">{letter}</span>;
}
