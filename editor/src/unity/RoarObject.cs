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
    /// <summary>Marks a GameObject that came from a Roar project (its Roar name and tags).</summary>
    public class RoarObject : MonoBehaviour
    {
        public string roarName = "";
        public List<string> tags = new List<string>();
        public bool onGround;

        public bool Is(string tag) { return tags.Contains(tag); }

        void OnEnable() { Roar.Register(this); }
        void OnDisable() { Roar.Unregister(this); }
    }
}
