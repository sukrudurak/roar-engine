// Roar behaviours for Unity: the same ready-made behaviours as Roar Engine.
using UnityEngine;

namespace RoarEngine
{
    /// <summary>Move in eight directions (top-down games).</summary>
    [RequireComponent(typeof(Rigidbody2D))]
    public class RoarEightDirection : MonoBehaviour
    {
        public float speed = 200f;
        public bool rotate = false;
        Rigidbody2D body;

        void Awake()
        {
            body = GetComponent<Rigidbody2D>();
            body.gravityScale = 0f;
            body.freezeRotation = true;
        }

        void FixedUpdate()
        {
            var d = new Vector2((Roar.Key("right", false) ? 1f : 0f) - (Roar.Key("left", false) ? 1f : 0f),
                                (Roar.Key("up", false) ? 1f : 0f) - (Roar.Key("down", false) ? 1f : 0f));
            if (d.sqrMagnitude > 1f) d.Normalize();
            body.linearVelocity = d * speed / Roar.PixelsPerUnit;
            if (rotate && d != Vector2.zero) transform.rotation = Quaternion.Euler(0f, 0f, Mathf.Atan2(d.y, d.x) * Mathf.Rad2Deg);
        }
    }
}
