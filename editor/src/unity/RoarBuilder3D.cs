// Builds Unity 3D scenes from a Roar Engine 3D project (used by the generated RoarBuild menu).
// Roar 3D uses metres with y up like Unity. Roar's z points the other way, so the export turns z round for you.
using UnityEditor;
using UnityEngine;

public static class RoarBuilder3D
{
    const string MatFolder = "Assets/Roar/Materials";
    static int matCount;

    public static void Begin()
    {
        System.IO.Directory.CreateDirectory(MatFolder);
        System.IO.Directory.CreateDirectory("Assets/Roar/Meshes");
        matCount = 0;
    }

    static string Safe(string s)
    {
        foreach (var c in System.IO.Path.GetInvalidFileNameChars()) s = s.Replace(c, '-');
        return s;
    }

    static Color Hex(string hex)
    {
        Color c;
        return ColorUtility.TryParseHtmlString(hex, out c) ? c : Color.white;
    }

    /// <summary>A lit material (Universal Render Pipeline, or the built-in one), saved in Assets/Roar/Materials.</summary>
    public static Material Mat(string scene, string hex, float metal, float rough)
    {
        var shader = Shader.Find("Universal Render Pipeline/Lit");
        if (shader == null) shader = Shader.Find("Standard");
        var m = new Material(shader);
        var c = Hex(hex);
        if (m.HasProperty("_BaseColor")) m.SetColor("_BaseColor", c);
        if (m.HasProperty("_Color")) m.SetColor("_Color", c);
        if (m.HasProperty("_Metallic")) m.SetFloat("_Metallic", metal);
        if (m.HasProperty("_Smoothness")) m.SetFloat("_Smoothness", 1f - rough);
        if (m.HasProperty("_Glossiness")) m.SetFloat("_Glossiness", 1f - rough);
        AssetDatabase.CreateAsset(m, MatFolder + "/" + Safe(scene) + "-" + (matCount++) + ".mat");
        return m;
    }

    /// <summary>A shape: box, sphere, cylinder, cone, capsule or ground.</summary>
    public static GameObject Shape(string kind, string name, Vector3 pos, Quaternion rot, Vector3 size, Material mat)
    {
        GameObject go;
        switch (kind)
        {
            case "sphere": go = GameObject.CreatePrimitive(PrimitiveType.Sphere); break;
            case "cylinder": go = GameObject.CreatePrimitive(PrimitiveType.Cylinder); break;
            case "capsule": go = GameObject.CreatePrimitive(PrimitiveType.Capsule); break;
            case "ground": go = GameObject.CreatePrimitive(PrimitiveType.Plane); break;
            case "cone":
                go = new GameObject();
                go.AddComponent<MeshFilter>().sharedMesh = Cone();
                go.AddComponent<MeshRenderer>();
                go.AddComponent<MeshCollider>().convex = true;
                break;
            default: go = GameObject.CreatePrimitive(PrimitiveType.Cube); break;
        }
        go.name = name;
        go.transform.SetPositionAndRotation(pos, rot);
        go.transform.localScale = size;
        go.GetComponent<MeshRenderer>().sharedMaterial = mat;
        return go;
    }

    /// <summary>A cone 1 wide and 1 high, standing on its middle (Unity has no cone shape).</summary>
    static Mesh Cone()
    {
        const string path = "Assets/Roar/Meshes/RoarCone.asset";
        var old = AssetDatabase.LoadAssetAtPath<Mesh>(path);
        if (old != null) return old;
        const int n = 32;
        var v = new Vector3[n * 2 + 2];
        var t = new int[n * 6];
        v[n * 2] = new Vector3(0f, 0.5f, 0f);
        v[n * 2 + 1] = new Vector3(0f, -0.5f, 0f);
        for (int i = 0; i < n; i++)
        {
            float a = i * Mathf.PI * 2f / n;
            var p = new Vector3(Mathf.Cos(a) * 0.5f, -0.5f, Mathf.Sin(a) * 0.5f);
            v[i] = p;          // side ring
            v[n + i] = p;      // bottom ring
            int j = (i + 1) % n;
            t[i * 6] = n * 2; t[i * 6 + 1] = j; t[i * 6 + 2] = i;
            t[i * 6 + 3] = n * 2 + 1; t[i * 6 + 4] = n + i; t[i * 6 + 5] = n + j;
        }
        var mesh = new Mesh { name = "RoarCone", vertices = v, triangles = t };
        mesh.RecalculateNormals();
        mesh.RecalculateBounds();
        AssetDatabase.CreateAsset(mesh, path);
        return mesh;
    }

    /// <summary>Real physics: type dynamic, static or kinematic.</summary>
    public static void AddPhysics(GameObject go, string type, float bounce, float friction, float density, bool fixedRotation, bool sensor)
    {
        var col = go.GetComponent<Collider>();
        if (col != null)
        {
            col.isTrigger = sensor;
            var pm = new PhysicsMaterial(go.name) { bounciness = bounce, dynamicFriction = friction, staticFriction = friction };
            AssetDatabase.CreateAsset(pm, MatFolder + "/physics-" + (matCount++) + ".asset");
            col.sharedMaterial = pm;
        }
        if (type == "static") return;
        var rb = go.AddComponent<Rigidbody>();
        rb.isKinematic = type == "kinematic";
        var b = col != null ? col.bounds.size : Vector3.one;
        rb.mass = Mathf.Max(0.01f, density * b.x * b.y * b.z);
        if (fixedRotation) rb.constraints = RigidbodyConstraints.FreezeRotation;
    }

    /// <summary>A bulb (point) or spot light. A spot looks at the target.</summary>
    public static GameObject MakeLight(string name, bool spot, Vector3 pos, Vector3 target, string hex, float intensity, float range, float spotAngle, bool shadows)
    {
        var go = new GameObject(name);
        go.transform.position = pos;
        var l = go.AddComponent<Light>();
        l.type = spot ? LightType.Spot : LightType.Point;
        l.color = Hex(hex);
        l.intensity = intensity;
        l.range = range;
        if (spot) { l.spotAngle = spotAngle; go.transform.LookAt(target); }
        l.shadows = shadows ? LightShadows.Soft : LightShadows.None;
        return go;
    }

    /// <summary>Words in the world (flat 3D text; swap for TextMeshPro for sharper letters).</summary>
    public static GameObject MakeText(string name, string text, Vector3 pos, Quaternion rot, float height, string hex)
    {
        var go = new GameObject(name);
        go.transform.SetPositionAndRotation(pos, rot);
        var tm = go.AddComponent<TextMesh>();
        tm.text = text;
        tm.fontSize = 100;
        tm.characterSize = height / 7f;
        tm.anchor = TextAnchor.LowerCenter;
        tm.alignment = TextAlignment.Center;
        tm.color = Hex(hex);
        var font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
        if (font != null) { tm.font = font; go.GetComponent<MeshRenderer>().sharedMaterial = font.material; }
        return go;
    }

    /// <summary>Snow, rain, sparks and friends: dots that fill a box and drift.</summary>
    public static GameObject MakeParticles(string name, Vector3 pos, Vector3 box, int count, string hex, float dotSize, Vector3 speed, float lifetime)
    {
        var go = new GameObject(name);
        go.transform.position = pos;
        var ps = go.AddComponent<ParticleSystem>();
        ps.Stop(true, ParticleSystemStopBehavior.StopEmittingAndClear);
        var main = ps.main;
        main.loop = true;
        main.prewarm = true;
        main.startLifetime = lifetime;
        main.startSpeed = 0f;
        main.startSize = dotSize;
        main.startColor = Hex(hex);
        main.maxParticles = count;
        main.simulationSpace = ParticleSystemSimulationSpace.World;
        var em = ps.emission;
        em.rateOverTime = count / lifetime;
        var shape = ps.shape;
        shape.shapeType = ParticleSystemShapeType.Box;
        shape.scale = box;
        var vel = ps.velocityOverLifetime;
        vel.enabled = true;
        vel.space = ParticleSystemSimulationSpace.World;
        vel.x = speed.x; vel.y = speed.y; vel.z = speed.z;
        var r = go.GetComponent<ParticleSystemRenderer>();
        var mat = AssetDatabase.GetBuiltinExtraResource<Material>("Default-ParticleSystem.mat");
        if (mat == null) mat = AssetDatabase.GetBuiltinExtraResource<Material>("Default-Particle.mat");
        if (mat != null) r.sharedMaterial = mat;
        ps.Play();
        return go;
    }

    /// <summary>A model (.glb). Unity reads .glb files once the free glTFast package is added (see the guide).</summary>
    public static GameObject MakeModel(string name, string path, Vector3 pos, Quaternion rot, float scale)
    {
        var prefab = AssetDatabase.LoadAssetAtPath<GameObject>(path);
        GameObject go;
        if (prefab != null) go = (GameObject)PrefabUtility.InstantiatePrefab(prefab);
        else
        {
            Debug.LogWarning("[Roar] Cannot read " + path + " yet. Add the package com.unity.cloud.gltfast, then run Roar → Build scenes again.");
            go = GameObject.CreatePrimitive(PrimitiveType.Cube);
        }
        go.name = name;
        go.transform.SetPositionAndRotation(pos, rot);
        go.transform.localScale = Vector3.one * scale;
        return go;
    }

    /// <summary>The camera where the Roar game camera was, looking at the same point.</summary>
    public static Camera MakeCamera(Vector3 pos, Vector3 look, bool skyBox, string background)
    {
        var cam = Camera.main;
        if (cam == null) { var go = new GameObject("Main Camera") { tag = "MainCamera" }; cam = go.AddComponent<Camera>(); go.AddComponent<AudioListener>(); }
        cam.transform.position = pos;
        cam.transform.LookAt(look);
        cam.fieldOfView = 50f;
        cam.nearClipPlane = 0.1f;
        cam.farClipPlane = 1000f;
        if (!skyBox) { cam.clearFlags = CameraClearFlags.SolidColor; cam.backgroundColor = Hex(background); }
        return cam;
    }

    /// <summary>The sun: height above the horizon in degrees, its colour and strength.</summary>
    public static void Sun(float height, float turn, string hex, float intensity)
    {
        Light sun = null;
        foreach (var l in Object.FindObjectsByType<Light>(FindObjectsSortMode.None)) if (l.type == LightType.Directional) sun = l;
        if (sun == null) { var go = new GameObject("Sun"); sun = go.AddComponent<Light>(); sun.type = LightType.Directional; sun.shadows = LightShadows.Soft; }
        sun.transform.rotation = Quaternion.Euler(height, turn, 0f);
        sun.color = Hex(hex);
        sun.intensity = intensity;
    }
}
