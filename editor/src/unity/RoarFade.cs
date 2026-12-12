// Roar behaviours for Unity: the same ready-made behaviours as Roar Engine.
using UnityEngine;

namespace RoarEngine
{
    /// <summary>Fade out and (by default) disappear.</summary>
    public class RoarFade : MonoBehaviour
    {
        public float after = 0f;
        public float duration = 1f;
        public bool destroyAtEnd = true;
        float t;

        void Update()
        {
            t += Time.deltaTime;
            float k = Mathf.Clamp01((t - after) / Mathf.Max(duration, 0.0001f));
            var r = GetComponent<SpriteRenderer>();
            if (r != null) { var c = r.color; c.a = 1f - k; r.color = c; }
            if (k >= 1f) { if (destroyAtEnd) Destroy(gameObject); else enabled = false; }
        }
    }
}
