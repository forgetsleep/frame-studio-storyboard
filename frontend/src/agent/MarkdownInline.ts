import { defineComponent, h, type PropType, type VNodeChild } from "vue";
import type { Inline } from "./markdown";

function renderNodes(nodes: Inline[]): VNodeChild[] {
  return nodes.map((node) => {
    if (node.type === "text") return node.text;
    if (node.type === "br") return h("br");
    if (node.type === "code") return h("code", { class: "md-inline-code" }, node.text);
    if (node.type === "strong")
      return h("strong", renderNodes(node.children));
    if (node.type === "em") return h("em", renderNodes(node.children));
    if (node.type === "del") return h("del", renderNodes(node.children));
    if (node.type === "link")
      return h(
        "a",
        {
          href: node.href,
          target: node.href.startsWith("#") ? undefined : "_blank",
          rel: "noopener noreferrer nofollow",
        },
        renderNodes(node.children),
      );
    return "";
  });
}

/** Renders parsed inline markdown tokens as Vue text nodes (no v-html). */
export const MarkdownInline = defineComponent({
  name: "MarkdownInline",
  props: {
    nodes: {
      type: Array as PropType<Inline[]>,
      required: true,
    },
  },
  setup(props) {
    return () => h("span", { class: "md-inline" }, renderNodes(props.nodes));
  },
});
