// Builds Unity scenes from a Roar Engine project (used by the generated RoarBuild menu).
using System.Collections.Generic;
using UnityEditor;
using UnityEngine;
using RoarEngine;

public static class RoarBuilder
{
    public const string SpriteFolder = "Assets/Resources/RoarSprites/";

    /// <summary>Makes a picture usable as a sprite (and slices sprite sheets into frames).</summary>
    public static void PrepareSprite(string file, bool pixelArt, int frameWidth, int frameHeight, bool fullRect)
    {
        string path = SpriteFolder + file;
        var importer = AssetImporter.GetAtPath(path) as TextureImporter;
        if (importer == null) { Debug.LogWarning("[Roar] Missing picture " + path); return; }
        importer.textureType = TextureImporterType.Sprite;
        importer.spritePixelsPerUnit = Roar.PixelsPerUnit;
        importer.filterMode = pixelArt ? FilterMode.Point : FilterMode.Bilinear;
        importer.textureCompression = TextureImporterCompression.Uncompressed;
        importer.mipmapEnabled = false;
        var settings = new TextureImporterSettings();
        importer.ReadTextureSettings(settings);
        settings.spriteMeshType = fullRect ? SpriteMeshType.FullRect : SpriteMeshType.Tight;
        importer.SetTextureSettings(settings);
        if (frameWidth > 0 && frameHeight > 0)
        {
            int w, h;
            importer.GetSourceTextureWidthAndHeight(out w, out h);
            var metas = new List<SpriteMetaData>();
            int cols = Mathf.Max(1, w / frameWidth), rows = Mathf.Max(1, h / frameHeight);
            for (int r = 0; r < rows; r++)
                for (int c = 0; c < cols; c++)
                {
                    var m = new SpriteMetaData();
                    m.name = System.IO.Path.GetFileNameWithoutExtension(file) + "_" + (r * cols + c);
                    m.rect = new Rect(c * frameWidth, h - (r + 1) * frameHeight, frameWidth, frameHeight);
                    m.alignment = (int)SpriteAlignment.Center;
                    m.pivot = new Vector2(0.5f, 0.5f);
                    metas.Add(m);
                }
            importer.spriteImportMode = SpriteImportMode.Multiple;
#pragma warning disable 0618
            importer.spritesheet = metas.ToArray();
#pragma warning restore 0618
        }
        else importer.spriteImportMode = SpriteImportMode.Single;
        importer.SaveAndReimport();
    }

    public static Sprite[] Frames(string file)
    {
        var list = new List<Sprite>();
        foreach (var a in AssetDatabase.LoadAllAssetsAtPath(SpriteFolder + file)) if (a is Sprite) list.Add((Sprite)a);
        list.Sort((x, y) => Number(x.name).CompareTo(Number(y.name)));
        return list.ToArray();
    }
    static int Number(string name) { int i = name.LastIndexOf('_'); int n; return i >= 0 && int.TryParse(name.Substring(i + 1), out n) ? n : 0; }

    public static Color Colour(string hex)
    {
        Color c;
        return ColorUtility.TryParseHtmlString(hex, out c) ? c : Color.white;
    }

    public static Camera MakeCamera(float width, float height, string background)
    {
        var go = new GameObject("Main Camera");
        go.tag = "MainCamera";
        var cam = go.AddComponent<Camera>();
        cam.orthographic = true;
        cam.orthographicSize = height / 2f / Roar.PixelsPerUnit;
        cam.clearFlags = CameraClearFlags.SolidColor;
        cam.backgroundColor = Colour(background);
        go.transform.position = Roar.ToUnity(width / 2f, height / 2f) + new Vector3(0f, 0f, -10f);
        go.AddComponent<AudioListener>();
        go.AddComponent<RoarCamera>();
        return cam;
    }

    /// <summary>One Roar object: a box, ball, text or picture at a Roar position (pixels, y down).</summary>
    public static GameObject Make(string kind, string name, float x, float y, float width, float height, string colour,
        string sprite, int order, float rotation, float scale, float alpha, bool visible, string[] tags, Transform parent)
    {
        var go = new GameObject(name);
        if (parent != null) go.transform.SetParent(parent, false);
        go.transform.position = Roar.ToUnity(x, y);
        go.transform.rotation = Quaternion.Euler(0f, 0f, -rotation);
        go.transform.localScale = new Vector3(scale, scale, 1f);
        var ro = go.AddComponent<RoarObject>();
        ro.roarName = name;
        ro.tags.AddRange(tags);
        Vector2 size = new Vector2(width, height) / Roar.PixelsPerUnit;

        if (kind == "text")
        {
            var tm = go.AddComponent<TextMesh>();
            tm.font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
            go.GetComponent<MeshRenderer>().sharedMaterial = tm.font.material;
            tm.anchor = TextAnchor.MiddleCenter;
            tm.alignment = TextAlignment.Center;
            tm.fontSize = 64;
            // A TextMesh character is characterSize × fontSize × 0.1 units tall.
            tm.characterSize = (height / Roar.PixelsPerUnit) / (tm.fontSize * 0.1f);
            tm.fontStyle = FontStyle.Bold;
            var c = Colour(colour); c.a = alpha; tm.color = c;
            go.GetComponent<MeshRenderer>().sortingOrder = order;
            go.GetComponent<MeshRenderer>().enabled = visible;
            var box = go.AddComponent<BoxCollider2D>();
            box.isTrigger = true;
            box.size = new Vector2(Mathf.Max(size.x, 0.1f), size.y);
            return go;
        }

        var r = go.AddComponent<SpriteRenderer>();
        r.sortingOrder = order;
        r.enabled = visible;
        var col = Colour(colour); col.a = alpha;
        if (kind == "sprite")
        {
            r.sprite = AssetDatabase.LoadAssetAtPath<Sprite>(SpriteFolder + sprite);
            r.color = new Color(1f, 1f, 1f, alpha);
            if (r.sprite != null) size = r.sprite.bounds.size;
        }
        else
        {
            r.sprite = AssetDatabase.LoadAssetAtPath<Sprite>(SpriteFolder + (kind == "circle" ? "roar-circle.png" : "roar-square.png"));
            r.drawMode = SpriteDrawMode.Sliced;
            r.size = size;
            r.color = col;
        }

        if (kind == "circle") go.AddComponent<CircleCollider2D>().radius = size.x / 2f;
        else go.AddComponent<BoxCollider2D>().size = size;
        go.GetComponent<Collider2D>().isTrigger = true;
        return go;
    }

    /// <summary>Solid things block movement (tag "solid" in Roar).</summary>
    public static void Solid(GameObject go) { go.GetComponent<Collider2D>().isTrigger = false; }

    public static Rigidbody2D Body(GameObject go)
    {
        var b = go.GetComponent<Rigidbody2D>();
        if (b == null) b = go.AddComponent<Rigidbody2D>();
        go.GetComponent<Collider2D>().isTrigger = false;
        return b;
    }

    /// <summary>Real physics, like actor.physics() in Roar.</summary>
    public static void Physics(GameObject go, string type, float bounce, float friction, float density, bool fixedRotation, bool sensor)
    {
        var b = Body(go);
        b.bodyType = type == "static" ? RigidbodyType2D.Static : type == "kinematic" ? RigidbodyType2D.Kinematic : RigidbodyType2D.Dynamic;
        b.freezeRotation = fixedRotation;
        b.useAutoMass = true;
        var c = go.GetComponent<Collider2D>();
        c.density = Mathf.Max(0.01f, density);
        c.isTrigger = sensor;
        var m = new PhysicsMaterial2D(go.name + " material");
        m.bounciness = bounce;
        m.friction = friction;
        c.sharedMaterial = m;
    }

    public static void Animate(GameObject go, string file, int[] frames, float fps)
    {
        var all = Frames(file);
        var anim = go.AddComponent<RoarSheet>();
        var list = new List<Sprite>();
        foreach (var f in frames) if (f >= 0 && f < all.Length) list.Add(all[f]);
        if (list.Count == 0 && all.Length > 0) list.Add(all[0]);
        anim.frames = list.ToArray();
        anim.fps = fps;
        if (anim.frames.Length > 0) go.GetComponent<SpriteRenderer>().sprite = anim.frames[0];
    }
}
