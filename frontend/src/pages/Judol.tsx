import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import headCoin from "@/assets/head.png";
import tailCoin from "@/assets/tail.png";
import {
  Box,
  Button,
  Card,
  Field,
  HStack,
  Image,
  Input,
  Spinner,
  Stack,
  Text,
  VStack,
} from "@chakra-ui/react";
import Layout from "@/layout/Layout";
import { userClient } from "@/lib/user-client";
import { BetMultiplier } from "@/gen/pkl/users/v1/user_service_pb";
import { toaster } from "@/components/ui/toaster";
import { ConnectError } from "@connectrpc/connect";

type HistoryItem = {
  id: number;
  game: string;
  choice: string;
  amount: number;
  multiplier: number;
  result: string;
  payout: number;
  balanceAfter: number;
  createdAt: string;
};

type LastResult = {
  result: string;
  payout: number;
  balance: number;
};

function errMessage(e: unknown): string {
  return ConnectError.from(e).rawMessage || "Terjadi kesalahan";
}

// multTenths mengembalikan faktor pengali nominal taruhan (dalam 1/10).
function multTenths(m: BetMultiplier): number {
  switch (m) {
    case BetMultiplier.MULTIPLIER_1_5:
      return 1.5;
    case BetMultiplier.MULTIPLIER_3_0:
      return 3;
    case BetMultiplier.MULTIPLIER_2_0:
      return 2;
    default:
      return 2;
  }
}

export default function Judol() {
  const navigate = useNavigate();
  const [choice, setChoice] = useState<"gambar" | "angka">("gambar");
  const [amount, setAmount] = useState("100");
  const [multiplier, setMultiplier] = useState<BetMultiplier>(BetMultiplier.MULTIPLIER_2_0);
  const [balance, setBalance] = useState<number | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  // Sedang membaca saldo/riwayat dari database saat halaman dibuka.
  const [fetching, setFetching] = useState(true);
  const [lastResult, setLastResult] = useState<LastResult | null>(null);
  // Sisi koin yang sedang tampil; berubah saat memutar.
  const [coinFace, setCoinFace] = useState<"gambar" | "angka">("gambar");

  const token =
    localStorage.getItem("pkl_token") || sessionStorage.getItem("pkl_token");

  // Ambil saldo + riwayat sekaligus (dipakai saat muat awal & setelah taruhan).
  const fetchData = async () => {
    const [bal, h] = await Promise.all([
      userClient.getBalance({}),
      userClient.getHistory({}),
    ]);
    return {
      balance: Number(bal.balance),
      bets: h.bets.map((b) => ({
        id: Number(b.id),
        game: b.game,
        choice: b.choice,
        amount: Number(b.amount),
        multiplier: Number(b.multiplier),
        result: b.result,
        payout: Number(b.payout),
        balanceAfter: Number(b.balanceAfter),
        createdAt: b.createdAt,
      })),
    };
  };

  // Putar koin: balik sisi berulang kali, lalu kembali ke pilihan.
  function flipCoin() {
    let step = 0;
    const timer = setInterval(() => {
      step++;
      setCoinFace((f) => (f === "gambar" ? "angka" : "gambar"));
      if (step >= 12) {
        clearInterval(timer);
        setCoinFace(choice);
      }
    }, 70);
  }

  // Muat data awal. setState sengaja di dalam callback .then, bukan di body effect.
  useEffect(() => {
    if (!token) {
      navigate("/login");
      return;
    }
    let cancelled = false;
    setFetching(true);
    fetchData()
      .then((d) => {
        if (cancelled) return;
        setBalance(d.balance);
        setHistory(d.bets);
      })
      .catch((e) => {
        if (cancelled) return;
        toaster.create({
          title: "Gagal memuat data",
          description: errMessage(e),
          type: "error",
        });
      })
      .finally(() => {
        if (!cancelled) setFetching(false);
      });
    return () => {
      cancelled = true;
    };
  }, [navigate, token]);

  const placeBet = async () => {
    const nominal = Number(amount);
    if (!Number.isFinite(nominal) || nominal < 10) {
      toaster.create({
        title: "Taruhan tidak valid",
        description: "Minimal taruhan 10 poin.",
        type: "error",
      });
      return;
    }
    const effectiveBet = nominal * multTenths(multiplier);

    setLoading(true);
    flipCoin();
    await new Promise((resolve) => setTimeout(resolve, 900));
    try {
      const res = await userClient.placeBet({
        game: "coinflip",
        choice,
        amount: BigInt(nominal),
        multiplier,
      });
      setBalance(Number(res.balance));
      setCoinFace(
        res.result === "menang"
          ? choice
          : choice === "gambar"
            ? "angka"
            : "gambar",
      );
      setLastResult({
        result: res.result,
        payout: Number(res.payout),
        balance: Number(res.balance),
      });
      toaster.create({
        title: res.result === "menang" ? "Menang 🎉" : "Kalah",
        description:
          res.result === "menang"
            ? `Taruhan efektif ${Math.round(
                effectiveBet,
              )} poin · +${Number(res.payout)}`
            : `Taruhan efektif ${Math.round(
                effectiveBet,
              )} poin · ${-Number(res.payout)} hilang`,
        type: res.result === "menang" ? "success" : "error",
      });
      fetchData()
        .then((d) => {
          setBalance(d.balance);
          setHistory(d.bets);
        })
        .catch(() => {});
    } catch (e) {
      toaster.create({
        title: "Taruhan gagal",
        description: errMessage(e),
        type: "error",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Layout>
      <VStack gap="6" align="stretch" mt="6">
        <Card.Root>
          <Card.Header>
            <Card.Title>Judol — Coin Flip</Card.Title>
            <Card.Description>
              Pilih head/tail, lalu atur multiplier (1.5x/2x/3x) untuk men-scale nominal taruhan.
              Kemenangan dapat 1.9x taruhan efektif. Minimal taruhan 10 poin.
            </Card.Description>
          </Card.Header>
          <Card.Body>
            <Stack gap="4">
              <HStack gap="2">
                <Text>
                  Saldo:{" "}
                  <strong>
                    {balance === null ? "…" : balance.toLocaleString("id-ID")}
                  </strong>
                </Text>
                {fetching && (
                  <HStack gap="1" color="gray.500">
                    <Spinner size="xs" />
                    <Text fontSize="sm">Membaca data…</Text>
                  </HStack>
                )}
              </HStack>

              {lastResult && (
                <Card.Root
                  variant="subtle"
                  colorPalette={
                    lastResult.result === "menang" ? "green" : "red"
                  }
                >
                  <Card.Body py="2">
                    <Text fontWeight="bold">
                      {lastResult.result === "menang" ? "Menang 🎉" : "Kalah"}
                    </Text>
                    <Text fontSize="sm">
                      {lastResult.result === "menang" ? "+" : ""}
                      {lastResult.payout.toLocaleString("id-ID")} poin · Saldo{" "}
                      {lastResult.balance.toLocaleString("id-ID")}
                    </Text>
                  </Card.Body>
                </Card.Root>
              )}

              <Field.Root>
                <Field.Label>Pilihan</Field.Label>
                <HStack gap="3">
                  <Button
                    onClick={() => {
                      setChoice("gambar");
                      setCoinFace("gambar");
                    }}
                    variant={choice === "gambar" ? "solid" : "outline"}
                  >
                    head
                  </Button>
                  <Button
                    onClick={() => {
                      setChoice("angka");
                      setCoinFace("angka");
                    }}
                    variant={choice === "angka" ? "solid" : "outline"}
                  >
                    tail
                  </Button>
                </HStack>
              </Field.Root>

              <Field.Root>
                <Field.Label>Multiplier</Field.Label>
                <HStack gap="3">
                  {(
                    [
                      [BetMultiplier.MULTIPLIER_1_5, "1.5x"],
                      [BetMultiplier.MULTIPLIER_2_0, "2x"],
                      [BetMultiplier.MULTIPLIER_3_0, "3x"],
                    ] as const
                  ).map(([value, label]) => (
                    <Button
                      key={label}
                      onClick={() => setMultiplier(value)}
                      variant={multiplier === value ? "solid" : "outline"}
                    >
                      {label}
                    </Button>
                  ))}
                </HStack>
              </Field.Root>

              <Box w="140px" h="140px" position="relative" mx="auto">
                <Box
                  position="absolute"
                  inset="0"
                  borderRadius="full"
                  backfaceVisibility="hidden"
                  transform={
                    coinFace === "gambar" ? "rotateX(0deg)" : "rotateX(180deg)"
                  }
                  transition="transform 0.07s linear"
                >
                  <Image
                    src={headCoin}
                    alt="Koin sisi kepala"
                    w="full"
                    h="full"
                    objectFit="contain"
                  />
                </Box>
                <Box
                  position="absolute"
                  inset="0"
                  borderRadius="full"
                  backfaceVisibility="hidden"
                  transform={
                    coinFace === "angka" ? "rotateX(0deg)" : "rotateX(-180deg)"
                  }
                  transition="transform 0.07s linear"
                >
                  <Image
                    src={tailCoin}
                    alt="Koin sisi ekor"
                    w="full"
                    h="full"
                    objectFit="contain"
                  />
                </Box>
              </Box>

              <Field.Root>
                <Field.Label>Nominal Taruhan</Field.Label>
                <Stack gap="2">
                  <Input
                    type="number"
                    min={10}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                  <HStack gap="2">
                    {[100, 300, 500, 1000].map((v) => (
                      <Button
                        key={v}
                        size="sm"
                        variant={Number(amount) === v ? "solid" : "outline"}
                        onClick={() => setAmount(String(v))}
                      >
                        {v}
                      </Button>
                    ))}
                  </HStack>
                </Stack>
              </Field.Root>

              <Button
                colorPalette="teal"
                loading={loading}
                onClick={placeBet}
                disabled={!token || fetching || balance === null}
              >
                {fetching ? "Menyiapkan…" : "Pasang Taruhan"}
              </Button>
            </Stack>
          </Card.Body>
        </Card.Root>

        <Card.Root>
          <Card.Header>
            <Card.Title>Riwayat Taruhan</Card.Title>
          </Card.Header>
          <Card.Body>
            {fetching ? (
              <HStack gap="2" color="gray.500">
                <Spinner size="sm" />
                <Text>Memuat riwayat taruhan…</Text>
              </HStack>
            ) : history.length === 0 ? (
              <Text color="gray.500">Belum ada taruhan.</Text>
            ) : (
              <Stack gap="2">
                {history.map((h) => (
                  <HStack
                    key={h.id}
                    justify="space-between"
                    borderBottomWidth="1px"
                    py="2"
                  >
                    <Text>
                      {h.choice === "gambar" ? "🪙 head" : "🔢 tail"} ·{" "}
                      {h.amount.toLocaleString("id-ID")}
                      <Text as="span" color="gray.500" fontSize="sm">
                        {" "}({h.multiplier}x)
                      </Text>
                    </Text>
                    <Text
                      color={h.result === "menang" ? "green.500" : "red.500"}
                      fontWeight="bold"
                    >
                      {h.result === "menang" ? "+" : ""}
                      {h.payout.toLocaleString("id-ID")}
                    </Text>
                  </HStack>
                ))}
              </Stack>
            )}
          </Card.Body>
        </Card.Root>
      </VStack>
    </Layout>
  );
}
