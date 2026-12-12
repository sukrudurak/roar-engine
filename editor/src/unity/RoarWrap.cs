// Roar behaviours for Unity: the same ready-made behaviours as Roar Engine.
using UnityEngine;

namespace RoarEngine
{
    /// <summary>Leave one side of the screen and come back on the other.</summary>
    public class RoarWrap : MonoBehaviour
    {
        void LateUpdate()
        {
            var cam = Camera.main;
            if (cam == null) return;
            Vector3 v = cam.WorldToViewportPoint(transform.position);
            bool moved = false;
            if (v.x < -0.05f) { v.x = 1.05f; moved = true; } else if (v.x > 1.05f) { v.x = -0.05f; moved = true; }
            if (v.y < -0.05f) { v.y = 1.05f; moved = true; } else if (v.y > 1.05f) { v.y = -0.05f; moved = true; }
            if (moved) transform.position = cam.ViewportToWorldPoint(v);
        }
    }
}
