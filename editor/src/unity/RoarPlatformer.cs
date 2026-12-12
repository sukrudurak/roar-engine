// Roar behaviours for Unity: the same ready-made behaviours as Roar Engine.
using UnityEngine;

namespace RoarEngine
{
    /// <summary>Run and jump (arrow keys / WASD, Space to jump). Lands on solid things.</summary>
    [RequireComponent(typeof(Rigidbody2D))]
    public class RoarPlatformer : MonoBehaviour
    {
        [Tooltip("Pixels per second")] public float speed = 250f;
        [Tooltip("Jump speed in pixels per second")] public float jump = 520f;
        [Tooltip("Pull down in pixels per second²")] public float gravity = 1400f;
        [Tooltip("1 = normal jump, 2 = double jump")] public int jumps = 1;
        public bool controls = true;

        Rigidbody2D body;
        RoarObject roar;
        int jumpsLeft;
        bool wantJump;

        void Awake()
        {
            body = GetComponent<Rigidbody2D>();
            roar = GetComponent<RoarObject>();
            body.gravityScale = gravity / Roar.PixelsPerUnit / Mathf.Max(0.01f, -Physics2D.gravity.y);
            body.freezeRotation = true;
            body.collisionDetectionMode = CollisionDetectionMode2D.Continuous;
        }

        /// <summary>Jump now (for touch buttons or events).</summary>
        public void Jump() { wantJump = true; }

        bool OnGround()
        {
            var c = GetComponent<Collider2D>();
            if (c == null) return false;
            var b = c.bounds;
            var hits = Physics2D.OverlapBoxAll(new Vector2(b.center.x, b.min.y - 0.03f), new Vector2(b.size.x * 0.9f, 0.04f), 0f);
            foreach (var h in hits) if (h != c && !h.isTrigger) return true;
            return false;
        }

        void Update()
        {
            if (controls && Roar.Key("jump", true)) wantJump = true;
        }

        void FixedUpdate()
        {
            bool ground = OnGround();
            if (roar != null) roar.onGround = ground;
            if (ground) jumpsLeft = jumps;
            float dir = 0f;
            if (controls) dir = (Roar.Key("right", false) ? 1f : 0f) - (Roar.Key("left", false) ? 1f : 0f);
            var v = body.linearVelocity;
            v.x = dir * speed / Roar.PixelsPerUnit;
            if (wantJump && (ground || jumpsLeft > 0))
            {
                v.y = jump / Roar.PixelsPerUnit;
                jumpsLeft--;
            }
            wantJump = false;
            body.linearVelocity = v;
            var r = GetComponent<SpriteRenderer>();
            if (r != null && dir != 0f) r.flipX = dir < 0f;
        }
    }
}
