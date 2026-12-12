// Roar runtime for Unity — made by the Roar Engine Unity starter export.
// Helpers that the generated event scripts use: find objects by name or #tag,
// game-wide variables, small sums like "score + 1", sounds and effects.
using System;
using System.Collections.Generic;
using System.Globalization;
using UnityEngine;
#if ENABLE_INPUT_SYSTEM && !ENABLE_LEGACY_INPUT_MANAGER
using UnityEngine.InputSystem;
#endif

namespace RoarEngine
{
    /// <summary>Objects picked by conditions in one event (like Construct and Roar Engine).</summary>
    public class Picked
    {
        readonly Dictionary<string, List<RoarObject>> map = new Dictionary<string, List<RoarObject>>();
        public bool Has(string target) { return map.ContainsKey(target); }
        public void Set(string target, List<RoarObject> list) { map[target] = list; }
        /// <summary>The picked objects for a target, or every object that matches it.</summary>
        public List<RoarObject> Get(string target) { return map.ContainsKey(target) ? map[target] : Roar.Find(target); }
    }

    public static class Roar
    {
        /// <summary>Pixels in one Unity unit (Roar uses pixels, Unity uses units).</summary>
        public const float PixelsPerUnit = 100f;

        static readonly List<RoarObject> all = new List<RoarObject>();
        public static readonly Dictionary<string, object> Vars = new Dictionary<string, object>();
        static readonly Dictionary<string, float> timers = new Dictionary<string, float>();

        public static void Register(RoarObject o) { if (!all.Contains(o)) all.Add(o); }
        public static void Unregister(RoarObject o) { all.Remove(o); }

        /// <summary>"Player" = objects named Player (and their copies); "#coin" = objects tagged coin.</summary>
        public static List<RoarObject> Find(string target)
        {
            var list = new List<RoarObject>();
            bool tag = target.StartsWith("#");
            string key = tag ? target.Substring(1) : target;
            foreach (var o in all)
                if (o != null && o.isActiveAndEnabled && (tag ? o.Is(key) : o.roarName == key)) list.Add(o);
            return list;
        }

        // ---------- Variables and values ----------

        public static void SetVarDefault(string name, object value) { if (!Vars.ContainsKey(name)) Vars[name] = value; }
        public static object GetVar(string name) { return Vars.ContainsKey(name) ? Vars[name] : 0f; }
        public static void SetVar(string name, object value) { Vars[name] = value; }
        public static void AddVar(string name, float amount) { Vars[name] = ToNumber(GetVar(name)) + amount; }

        public static float ToNumber(object v)
        {
            if (v is float) return (float)v;
            if (v is int) return (int)v;
            if (v is bool) return (bool)v ? 1f : 0f;
            float f;
            return float.TryParse(Convert.ToString(v, CultureInfo.InvariantCulture), NumberStyles.Float, CultureInfo.InvariantCulture, out f) ? f : 0f;
        }

        /// <summary>Works out a value: a number, a variable, or a small sum like "score + 1" or "random(1, 6)".</summary>
        public static object Value(string text, RoarObject self = null)
        {
            if (text == null) return 0f;
            float n;
            if (float.TryParse(text.Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out n)) return n;
            try { return new Sum(text, self).Run(); }
            catch (Exception) { return text; }
        }
        public static float Num(string text, RoarObject self = null) { return ToNumber(Value(text, self)); }

        /// <summary>"Score: {score}" becomes "Score: 7".</summary>
        public static string Fill(string text, RoarObject self = null)
        {
            var sb = new System.Text.StringBuilder();
            int i = 0;
            while (i < text.Length)
            {
                int a = text.IndexOf('{', i);
                if (a < 0) { sb.Append(text.Substring(i)); break; }
                int b = text.IndexOf('}', a);
                if (b < 0) { sb.Append(text.Substring(i)); break; }
                sb.Append(text.Substring(i, a - i));
                object v = Value(text.Substring(a + 1, b - a - 1), self);
                sb.Append(v is float ? ((float)v).ToString("0.##", CultureInfo.InvariantCulture) : Convert.ToString(v, CultureInfo.InvariantCulture));
                i = b + 1;
            }
            return sb.ToString();
        }

        public static bool Compare(object a, string op, object b)
        {
            float x = ToNumber(a), y = ToNumber(b);
            bool numbers = !(a is string) || !(b is string);
            switch (op)
            {
                case "=": return numbers ? Mathf.Approximately(x, y) : Convert.ToString(a) == Convert.ToString(b);
                case "!=": return numbers ? !Mathf.Approximately(x, y) : Convert.ToString(a) != Convert.ToString(b);
                case "<": return x < y;
                case "<=": return x <= y;
                case ">": return x > y;
                case ">=": return x >= y;
            }
            return false;
        }

        /// <summary>True once every few seconds (for "Every … seconds").</summary>
        public static bool Every(string key, float seconds)
        {
            float t = (timers.ContainsKey(key) ? timers[key] : 0f) + Time.deltaTime;
            if (t < seconds) { timers[key] = t; return false; }
            timers[key] = t - seconds;
            return true;
        }

        // ---------- Positions (Roar pixels <-> Unity units) ----------

        public static Vector3 ToUnity(float x, float y) { return new Vector3(x / PixelsPerUnit, -y / PixelsPerUnit, 0f); }
        public static float RoarX(RoarObject o) { return o.transform.position.x * PixelsPerUnit; }
        public static float RoarY(RoarObject o) { return -o.transform.position.y * PixelsPerUnit; }

        public static object GetProp(RoarObject o, string prop)
        {
            var body = o.GetComponent<Rigidbody2D>();
            switch (prop)
            {
                case "x": return RoarX(o);
                case "y": return RoarY(o);
                case "vx": return body != null ? body.linearVelocity.x * PixelsPerUnit : 0f;
                case "vy": return body != null ? -body.linearVelocity.y * PixelsPerUnit : 0f;
                case "rotation": return -o.transform.eulerAngles.z;
                case "scale": return o.transform.localScale.y;
                case "alpha": var r = o.GetComponent<SpriteRenderer>(); return r != null ? r.color.a : 1f;
                case "visible": var rv = o.GetComponent<Renderer>(); return rv == null || rv.enabled;
                case "flipX": var rf = o.GetComponent<SpriteRenderer>(); return rf != null && rf.flipX;
            }
            return 0f;
        }

        public static void SetProp(RoarObject o, string prop, object value)
        {
            float v = ToNumber(value);
            var p = o.transform.position;
            var body = o.GetComponent<Rigidbody2D>();
            switch (prop)
            {
                case "x": o.transform.position = new Vector3(v / PixelsPerUnit, p.y, p.z); break;
                case "y": o.transform.position = new Vector3(p.x, -v / PixelsPerUnit, p.z); break;
                case "vx": if (body != null) body.linearVelocity = new Vector2(v / PixelsPerUnit, body.linearVelocity.y); break;
                case "vy": if (body != null) body.linearVelocity = new Vector2(body.linearVelocity.x, -v / PixelsPerUnit); break;
                case "rotation": o.transform.rotation = Quaternion.Euler(0f, 0f, -v); break;
                case "scale": o.transform.localScale = new Vector3(v, v, 1f); break;
                case "alpha":
                    var r = o.GetComponent<SpriteRenderer>();
                    if (r != null) { var c = r.color; c.a = Mathf.Clamp01(v); r.color = c; }
                    break;
                case "visible": var rv = o.GetComponent<Renderer>(); if (rv != null) rv.enabled = v > 0f; break;
                case "flipX": var rf = o.GetComponent<SpriteRenderer>(); if (rf != null) rf.flipX = v > 0f; break;
            }
        }

        // ---------- Conditions ----------

        public static Bounds BoundsOf(RoarObject o)
        {
            var c = o.GetComponent<Collider2D>();
            if (c != null) return c.bounds;
            var r = o.GetComponent<Renderer>();
            return r != null ? r.bounds : new Bounds(o.transform.position, Vector3.zero);
        }

        /// <summary>"A touches B": picks the A objects and the B objects that touch.</summary>
        public static bool Overlaps(Picked picked, string a, string b)
        {
            var listA = picked.Get(a);
            var listB = picked.Get(b);
            var hitA = new List<RoarObject>();
            var hitB = new List<RoarObject>();
            foreach (var x in listA)
                foreach (var y in listB)
                    if (x != y && BoundsOf(x).Intersects(BoundsOf(y)))
                    {
                        if (!hitA.Contains(x)) hitA.Add(x);
                        if (!hitB.Contains(y)) hitB.Add(y);
                    }
            if (hitA.Count == 0) return false;
            picked.Set(a, hitA);
            picked.Set(b, hitB);
            return true;
        }

        public static bool Filter(Picked picked, string target, Func<RoarObject, bool> test)
        {
            var list = new List<RoarObject>();
            foreach (var o in picked.Get(target)) if (test(o)) list.Add(o);
            if (list.Count == 0) return false;
            picked.Set(target, list);
            return true;
        }

        public static bool Clicked(Picked picked, string target)
        {
            if (!MouseClickedNow() || Camera.main == null) return false;
            Vector3 w = Camera.main.ScreenToWorldPoint(MousePosition());
            return Filter(picked, target, o => BoundsOf(o).Contains(new Vector3(w.x, w.y, o.transform.position.z)));
        }

        public static bool OffScreen(RoarObject o)
        {
            if (Camera.main == null) return false;
            Vector3 v = Camera.main.WorldToViewportPoint(o.transform.position);
            return v.x < -0.1f || v.x > 1.1f || v.y < -0.1f || v.y > 1.1f;
        }

        /// <summary>Roar key names: left, right, up, down, jump, action, or Unity key names.</summary>
        public static bool Key(string name, bool pressedNow)
        {
            switch (name)
            {
                case "left": return K("LeftArrow", pressedNow) || K("A", pressedNow);
                case "right": return K("RightArrow", pressedNow) || K("D", pressedNow);
                case "up": return K("UpArrow", pressedNow) || K("W", pressedNow);
                case "down": return K("DownArrow", pressedNow) || K("S", pressedNow);
                case "jump": return K("Space", pressedNow) || K("UpArrow", pressedNow) || K("W", pressedNow);
                case "action": return K("Space", pressedNow) || K("Return", pressedNow);
            }
            string n = name.StartsWith("Key") ? name.Substring(3) : name;
            if (n == "ShiftLeft") n = "LeftShift";
            if (n == "Enter") n = "Return";
            return K(n, pressedNow);
        }

        // Works with both of Unity's input systems: the new Input System package
        // (the default in many Unity 6 projects) and the older Input Manager.
#if ENABLE_INPUT_SYSTEM && !ENABLE_LEGACY_INPUT_MANAGER
        static bool K(string name, bool pressedNow)
        {
            var kb = Keyboard.current;
            if (kb == null) return false;
            if (name == "Return") name = "Enter";
            UnityEngine.InputSystem.Key key;
            if (!Enum.TryParse(name, true, out key) || key == UnityEngine.InputSystem.Key.None) return false;
            var k = kb[key];
            return pressedNow ? k.wasPressedThisFrame : k.isPressed;
        }
        static bool MouseClickedNow() { return Mouse.current != null && Mouse.current.leftButton.wasPressedThisFrame; }
        static Vector3 MousePosition() { return Mouse.current != null ? (Vector3)Mouse.current.position.ReadValue() : Vector3.zero; }
#else
        static bool K(string name, bool pressedNow)
        {
            KeyCode c;
            if (!Enum.TryParse(name, true, out c)) return false;
            return pressedNow ? Input.GetKeyDown(c) : Input.GetKey(c);
        }
        static bool MouseClickedNow() { return Input.GetMouseButtonDown(0); }
        static Vector3 MousePosition() { return Input.mousePosition; }
#endif

        // ---------- Actions ----------

        public static void Destroy(RoarObject o) { if (o != null) UnityEngine.Object.Destroy(o.gameObject); }

        public static void SetText(RoarObject o, string text)
        {
            var t = o.GetComponent<TextMesh>();
            if (t != null) t.text = text;
        }

        /// <summary>A copy of the object called name (from the hidden Templates) at a Roar position.</summary>
        public static RoarObject Spawn(string name, float x, float y)
        {
            var root = GameObject.Find("Roar Templates");
            if (root == null) return null;
            var template = root.transform.Find(name);
            if (template == null) { Debug.LogWarning("[Roar] No object called " + name + " to copy."); return null; }
            var copy = UnityEngine.Object.Instantiate(template.gameObject, ToUnity(x, y), template.rotation);
            copy.name = name;
            copy.SetActive(true);
            return copy.GetComponent<RoarObject>();
        }

        public static void Jump(RoarObject o)
        {
            var p = o.GetComponent<RoarPlatformer>();
            if (p != null) p.Jump();
        }

        public static void Glide(MonoBehaviour host, RoarObject o, string prop, float to, float seconds)
        {
            host.StartCoroutine(GlideRoutine(o, prop, to, seconds));
        }
        static System.Collections.IEnumerator GlideRoutine(RoarObject o, string prop, float to, float seconds)
        {
            float from = ToNumber(GetProp(o, prop)), t = 0f;
            while (o != null && t < seconds)
            {
                t += Time.deltaTime;
                float k = Mathf.Clamp01(t / Mathf.Max(seconds, 0.0001f));
                k = 1f - (1f - k) * (1f - k);
                SetProp(o, prop, Mathf.Lerp(from, to, k));
                yield return null;
            }
        }

        public static void Shake(float power) { var c = Camera.main != null ? Camera.main.GetComponent<RoarCamera>() : null; if (c != null) c.Shake(power / PixelsPerUnit); }

        public static void Burst(RoarObject o, string colour)
        {
            Color c;
            if (!ColorUtility.TryParseHtmlString(colour, out c)) c = Color.white;
            var sprite = Resources.Load<Sprite>("RoarSprites/roar-circle");
            for (int i = 0; i < 12; i++)
            {
                var g = new GameObject("spark");
                g.transform.position = o.transform.position;
                g.transform.localScale = Vector3.one * UnityEngine.Random.Range(0.06f, 0.12f);
                var r = g.AddComponent<SpriteRenderer>();
                r.sprite = sprite;
                r.color = c;
                r.sortingOrder = 1000;
                var spark = g.AddComponent<RoarSpark>();
                float a = UnityEngine.Random.value * Mathf.PI * 2f, s = UnityEngine.Random.Range(1f, 2.6f);
                spark.velocity = new Vector2(Mathf.Cos(a) * s, Mathf.Sin(a) * s);
            }
        }

        public static void PlaySound(string name)
        {
            var clip = Resources.Load<AudioClip>("RoarSounds/" + name);
            if (clip == null) { Debug.LogWarning("[Roar] No sound called " + name + "."); return; }
            if (Camera.main != null) AudioSource.PlayClipAtPoint(clip, Camera.main.transform.position);
        }

        public static void GoTo(string scene) { UnityEngine.SceneManagement.SceneManager.LoadScene(scene); }
        public static void Restart() { GoTo(UnityEngine.SceneManagement.SceneManager.GetActiveScene().name); }

        // ---------- A tiny calculator for values like "score * 2 + 1" ----------

        class Sum
        {
            readonly string s; int i; readonly RoarObject self;
            public Sum(string text, RoarObject self) { s = text; this.self = self; }
            public object Run() { object v = Add(); Skip(); if (i < s.Length) throw new FormatException(); return v; }
            void Skip() { while (i < s.Length && char.IsWhiteSpace(s[i])) i++; }
            object Add()
            {
                object a = Mul();
                for (;;)
                {
                    Skip();
                    if (i < s.Length && (s[i] == '+' || s[i] == '-'))
                    {
                        char op = s[i++];
                        object b = Mul();
                        if (op == '+' && (a is string || b is string)) a = Convert.ToString(a, CultureInfo.InvariantCulture) + Convert.ToString(b, CultureInfo.InvariantCulture);
                        else a = op == '+' ? ToNumber(a) + ToNumber(b) : ToNumber(a) - ToNumber(b);
                    }
                    else return a;
                }
            }
            object Mul()
            {
                object a = Unary();
                for (;;)
                {
                    Skip();
                    if (i < s.Length && (s[i] == '*' || s[i] == '/' || s[i] == '%'))
                    {
                        char op = s[i++];
                        float x = ToNumber(a), y = ToNumber(Unary());
                        a = op == '*' ? x * y : op == '/' ? (y == 0f ? 0f : x / y) : (y == 0f ? 0f : x % y);
                    }
                    else return a;
                }
            }
            object Unary()
            {
                Skip();
                if (i < s.Length && s[i] == '-') { i++; return -ToNumber(Unary()); }
                return Atom();
            }
            object Atom()
            {
                Skip();
                if (i >= s.Length) throw new FormatException();
                char c = s[i];
                if (c == '(') { i++; object v = Add(); Skip(); i++; return v; }
                if (c == '\'' || c == '"')
                {
                    int end = s.IndexOf(c, i + 1);
                    string str = s.Substring(i + 1, end - i - 1);
                    i = end + 1;
                    return str;
                }
                if (char.IsDigit(c) || c == '.')
                {
                    int st = i;
                    while (i < s.Length && (char.IsDigit(s[i]) || s[i] == '.')) i++;
                    return float.Parse(s.Substring(st, i - st), CultureInfo.InvariantCulture);
                }
                int start = i;
                while (i < s.Length && (char.IsLetterOrDigit(s[i]) || s[i] == '_' || s[i] == '.')) i++;
                string word = s.Substring(start, i - start);
                Skip();
                if (i < s.Length && s[i] == '(')
                {
                    i++;
                    var args = new List<float>();
                    Skip();
                    while (i < s.Length && s[i] != ')') { args.Add(ToNumber(Add())); Skip(); if (i < s.Length && s[i] == ',') i++; Skip(); }
                    i++;
                    if (word == "random" && args.Count == 2) return (float)UnityEngine.Random.Range((int)args[0], (int)args[1] + 1);
                    if (word == "round" && args.Count == 1) return Mathf.Round(args[0]);
                    throw new FormatException();
                }
                if (word.StartsWith("self.") && self != null) return GetProp(self, word.Substring(5));
                if (word == "true") return 1f;
                if (word == "false") return 0f;
                return GetVar(word);
            }
        }
    }
}
