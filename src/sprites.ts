/**
 * Art drops in by file name. Any image in assets/art whose name is a sprite id replaces the
 * lettered tile the game draws for it, with no code to change. ART.md lists the ids.
 */
const files = import.meta.glob<string>("../assets/art/*.{png,svg,webp}", { eager: true, query: "?url", import: "default" });

const images = new Map<string, HTMLImageElement>();

/** Starts loading whatever art there is. `onLoad` runs as each image arrives, so the screen can redraw. */
export const loadSprites = (onLoad: () => void): void => {
    for (const [path, url] of Object.entries(files)) {
        const id = path.slice(path.lastIndexOf("/") + 1, path.lastIndexOf("."));
        const image = new Image();
        image.onload = (): void => {
            images.set(id, image);
            onLoad();
        };
        image.src = url;
    }
};

/** The art for an id, if any has been made and has loaded. */
export const spriteFor = (id: string): HTMLImageElement | undefined => images.get(id);
