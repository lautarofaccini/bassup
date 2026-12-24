/** The big text. Its size depends on its length, so it takes a single line. */
export function Heading(props: { text: string | number }) {
  return <h1 style={{ "--letters": String(props.text).length }}>{props.text}</h1>;
}
