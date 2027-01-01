import Image from "next/image";
import type { DishArtName } from "./mock-data";

/** Photos of the demo shop, all free to use (CC0 or public domain), cut for this page.
 *  pho: rawpixel 5906642; bun: flickr 53813178641; rice: wordpress.org/photos 23264a8f1c; tea: flickr 29565815426;
 *  stock-bun: cut from bun; stock-beef: rawpixel 5913301; stock-chicken: rawpixel 5914179; stock-rice: rawpixel 5905176. */
export function FoodPhoto({ file }: { file: string }) {
  return <Image className="mk-art" src={`/landing/food/${file}.webp`} alt="" width={480} height={480} unoptimized />;
}

export default function DishArt({ name }: { name: DishArtName }) {
  return <FoodPhoto file={name} />;
}
