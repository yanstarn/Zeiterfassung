/// <reference path="../pb_data/types.d.ts" />
/**
 * Praxislogo: wird in den Einstellungen hochgeladen und in der App als Stempel-Knopf gezeigt.
 */
migrate(
  (app) => {
    const c = app.findCollectionByNameOrId("einstellungen");
    c.fields.add(
      new FileField({
        name: "logo",
        maxSelect: 1,
        maxSize: 2 * 1024 * 1024,
        mimeTypes: ["image/png", "image/jpeg", "image/webp"],
        thumbs: ["512x512f"],
      })
    );
    app.save(c);
  },
  (app) => {
    const c = app.findCollectionByNameOrId("einstellungen");
    c.fields.removeByName("logo");
    app.save(c);
  }
);
