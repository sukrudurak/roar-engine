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
    /// <summary>A little spark from Burst: flies out, falls and fades.</summary>
    public class RoarSpark : MonoBehaviour
    {
        public Vector2 velocity;
        float life = 0.7f;
        void Update()
        {
            velocity += new Vector2(0f, -6f) * Time.deltaTime;
            transform.position += (Vector3)(velocity * Time.deltaTime);
            life -= Time.deltaTime;
            transform.localScale *= 0.97f;
            if (life <= 0f) Destroy(gameObject);
        }
    }
}
