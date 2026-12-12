const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
async function main() {
  const products = [
    { id: "sunflower-1", name: "Single Crochet Sunflower", description: "One cheerful bloom, made by hand.", price: 199, stock: 50, active: true, image: "/images/sunflower-single.png" },
    { id: "sunflower-2", name: "Sunflower Pair", description: "Two little blooms to share the joy.", price: 299, stock: 50, active: true, image: "/images/sunflower-pair.png" }
  ];
  for (const product of products) {
    await prisma.product.upsert({ where: { id: product.id }, update: {}, create: product });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
